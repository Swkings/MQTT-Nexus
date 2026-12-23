// Package mqttclient manages the desktop application's single MQTT 3.1.1 session.
package mqttclient

import (
	"context"
	"crypto/tls"
	"errors"
	"net"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode/utf8"

	"github.com/Swkings/MQTT-Nexus/internal/storage"
	mqtt "github.com/eclipse/paho.mqtt.golang"
	"github.com/eclipse/paho.mqtt.golang/packets"
)

type Options struct {
	BrokerID string `json:"brokerId"`
	ClientID string `json:"clientId"`
	Username string `json:"username"`
	Password string `json:"password"`
	Clean    bool   `json:"clean"`
}

type Command struct {
	Type    string `json:"type"`
	Topic   string `json:"topic"`
	Payload string `json:"payload"`
	QoS     byte   `json:"qos"`
}

type Event struct {
	Type         string `json:"type"`
	Message      string `json:"message,omitempty"`
	Reconnecting bool   `json:"reconnecting"`
}

type Client struct {
	mu      sync.Mutex
	current *session
	save    func([]storage.Message) error
	notify  func(string, Event)
}

type session struct {
	id       string
	cancel   context.CancelCauseFunc
	done     chan struct{}
	recorder recorder
	active   atomic.Pointer[connection]
}

type connection struct {
	mqtt.Client
	lost chan struct{}
}

func New(save func([]storage.Message) error, notify func(string, Event)) *Client {
	return &Client{save: save, notify: notify}
}

func brokerURL(raw string) (*url.URL, error) {
	invalid := errors.New("Invalid MQTT broker URL")
	u, err := url.Parse(raw)
	if err != nil || u.Hostname() == "" || u.User != nil || u.Fragment != "" {
		return nil, invalid
	}
	port := map[string]string{"mqtt": "1883", "mqtts": "8883", "ws": "80", "wss": "443"}[u.Scheme]
	if port == "" {
		return nil, invalid
	}
	if u.Port() == "" {
		u.Host = net.JoinHostPort(u.Hostname(), port)
	} else if p, err := strconv.ParseUint(u.Port(), 10, 16); err != nil || p == 0 {
		return nil, invalid
	}
	return u, nil
}

func (c *Client) Connect(id, raw string, options Options) error {
	u, err := brokerURL(raw)
	if err != nil {
		return err
	}
	if options.BrokerID == "" {
		options.BrokerID = "default"
	}
	if len(options.ClientID) > 65535 || len(options.Username) > 65535 || len(options.Password) > 65535 {
		return errors.New("MQTT connection field exceeds 65535 bytes")
	}
	if options.Password != "" && options.Username == "" {
		return errors.New("An MQTT password requires a username")
	}

	c.mu.Lock()
	defer c.mu.Unlock()
	if err := c.stop(); err != nil {
		return err
	}
	ctx, cancel := context.WithCancelCause(context.Background())
	s := &session{
		id: id, cancel: cancel, done: make(chan struct{}),
		recorder: recorder{brokerID: options.BrokerID, save: c.save, fail: cancel},
	}
	c.current = s
	go s.run(ctx, s.clientOptions(u, options), func(e Event) { c.notify(id, e) })
	return nil
}

func (s *session) clientOptions(u *url.URL, options Options) *mqtt.ClientOptions {
	return mqtt.NewClientOptions().AddBroker(u.String()).SetProtocolVersion(4).
		SetClientID(options.ClientID).SetCleanSession(options.Clean).
		SetUsername(options.Username).SetPassword(options.Password).
		SetConnectTimeout(10 * time.Second).SetWriteTimeout(10 * time.Second).
		SetDefaultPublishHandler(s.recorder.receive).SetAutoReconnect(false)
}

// Each attempt owns its pending commands. Only React restores subscriptions,
// once it receives the connected event for the new CONNACK.
func (s *session) run(ctx context.Context, opts *mqtt.ClientOptions, emit func(Event)) {
	defer close(s.done)
	for ctx.Err() == nil {
		err := s.attempt(ctx, opts, emit)
		if ctx.Err() != nil {
			break
		}
		if err != nil {
			emit(Event{Type: "error", Message: err.Error()})
			if !errors.Is(err, packets.ErrorNetworkError) && !errors.Is(err, packets.ErrorRefusedServerUnavailable) {
				emit(Event{Type: "closed"})
				return
			}
		}
		emit(Event{Type: "closed", Reconnecting: true})
		select {
		case <-ctx.Done():
		case <-time.After(time.Second):
		}
	}
	if err := context.Cause(ctx); err != nil && !errors.Is(err, context.Canceled) {
		emit(Event{Type: "error", Message: "Message storage failed. " + err.Error()})
		emit(Event{Type: "closed"})
	}
}

func (s *session) attempt(ctx context.Context, opts *mqtt.ClientOptions, emit func(Event)) error {
	// Disconnect alone leaves Paho waiting for the broker's CONNACK. Close
	// the pending socket on cancellation so a stale login cannot replace a
	// new connection with the same client ID.
	dialCtx, cancel := context.WithCancel(context.Background())
	defer cancel()
	opts.SetCustomOpenConnectionFn(func(u *url.URL, o mqtt.ClientOptions) (net.Conn, error) {
		var socket net.Conn
		var err error
		switch u.Scheme {
		case "mqtt":
			socket, err = o.Dialer.DialContext(dialCtx, "tcp", u.Host)
		case "mqtts":
			dialer := tls.Dialer{NetDialer: o.Dialer, Config: o.TLSConfig}
			socket, err = dialer.DialContext(dialCtx, "tcp", u.Host)
		default:
			socket, err = mqtt.NewWebsocket(u.String(), o.TLSConfig, o.ConnectTimeout, o.HTTPHeaders, o.WebsocketOptions)
		}
		if err != nil {
			return nil, err
		}
		if err := dialCtx.Err(); err != nil {
			socket.Close()
			return nil, err
		}
		context.AfterFunc(dialCtx, func() { socket.Close() })
		return socket, nil
	})
	lost := make(chan struct{})
	opts.SetConnectionLostHandler(func(mqtt.Client, error) { close(lost) })
	conn := &connection{mqtt.NewClient(opts), lost}
	token := conn.Connect()
	select {
	case <-ctx.Done():
		cancel()
		conn.Disconnect(100)
		return ctx.Err()
	case <-token.Done():
		if err := token.Error(); err != nil {
			return err
		}
	}
	s.active.Store(conn)
	emit(Event{Type: "connected"})
	select {
	case <-ctx.Done():
		conn.Disconnect(100)
	case <-lost:
	}
	s.active.Store(nil)
	return nil
}

func (c *Client) Execute(id string, cmd Command) error {
	c.mu.Lock()
	s := c.current
	c.mu.Unlock()
	if s == nil || s.id != id {
		return errors.New("MQTT session is no longer active")
	}
	conn := s.active.Load()
	if conn == nil || !conn.IsConnectionOpen() {
		return errors.New("MQTT client is not connected")
	}
	if cmd.QoS > 2 || !validTopic(cmd.Topic, cmd.Type != "publish") {
		return errors.New("Invalid MQTT topic or QoS")
	}
	var token mqtt.Token
	switch cmd.Type {
	case "subscribe":
		token = conn.Subscribe(cmd.Topic, cmd.QoS, nil)
	case "unsubscribe":
		token = conn.Unsubscribe(cmd.Topic)
	case "publish":
		token = conn.Publish(cmd.Topic, cmd.QoS, false, cmd.Payload)
	default:
		return errors.New("Unknown MQTT command")
	}
	select {
	case <-s.done:
		return errors.New("MQTT session is no longer active")
	case <-conn.lost:
		return errors.New("MQTT connection lost")
	case <-time.After(30 * time.Second):
		return errors.New("Timed out waiting for the MQTT broker")
	case <-token.Done():
		if err := token.Error(); err != nil {
			return err
		}
		// Paho completes SUBACK successfully even when the broker refuses the filter.
		if sub, ok := token.(*mqtt.SubscribeToken); ok {
			for _, granted := range sub.Result() {
				if granted == 0x80 {
					return errors.New("Broker rejected the subscription")
				}
			}
		}
		return nil
	}
}

func validTopic(topic string, allowFilter bool) bool {
	if topic == "" || len(topic) > 65535 || !utf8.ValidString(topic) || strings.ContainsRune(topic, 0) {
		return false
	}
	for {
		level, rest, more := strings.Cut(topic, "/")
		if strings.ContainsAny(level, "+#") && !(allowFilter && (level == "+" || level == "#" && !more)) {
			return false
		}
		if !more {
			return true
		}
		topic = rest
	}
}

func (c *Client) Flush() error {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.current == nil {
		return nil
	}
	return c.current.recorder.flush()
}

func (c *Client) Disconnect(id string) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.current == nil || c.current.id != id {
		return nil
	}
	return c.stop()
}

func (c *Client) Close() error {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.stop()
}

func (c *Client) stop() error {
	s := c.current
	if s == nil {
		return nil
	}
	c.current = nil
	s.cancel(nil)
	<-s.done
	return s.recorder.close()
}
