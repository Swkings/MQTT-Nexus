package mqttclient

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"errors"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/Swkings/MQTT-Nexus/internal/storage"
	"github.com/coder/websocket"
	"github.com/eclipse/paho.mqtt.golang/packets"
)

func wait[T any](t *testing.T, ch <-chan T) T {
	t.Helper()
	select {
	case v := <-ch:
		return v
	case <-time.After(4 * time.Second):
		t.Fatal("Timed out waiting for MQTT response")
		var zero T
		return zero
	}
}

func read[T packets.ControlPacket](t *testing.T, conn net.Conn) T {
	t.Helper()
	p, err := packets.ReadPacket(conn)
	if err != nil {
		t.Fatal(err)
	}
	got, ok := p.(T)
	if !ok {
		t.Fatalf("Expected %T, received %T", got, p)
	}
	return got
}

func write(t *testing.T, conn net.Conn, bytes ...byte) {
	t.Helper()
	if _, err := conn.Write(bytes); err != nil {
		t.Fatal(err)
	}
}

func execute(c *Client, command Command) <-chan error {
	result := make(chan error, 1)
	go func() { result <- c.Execute("session", command) }()
	return result
}

func listener(t *testing.T) net.Listener {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { ln.Close() })
	ln.(*net.TCPListener).SetDeadline(time.Now().Add(5 * time.Second))
	return ln
}

func accept(t *testing.T, ln net.Listener) net.Conn {
	t.Helper()
	conn, err := ln.Accept()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { conn.Close() })
	conn.SetDeadline(time.Now().Add(5 * time.Second))
	return conn
}

func start(t *testing.T, ln net.Listener, save func([]storage.Message) error) (*Client, <-chan Event) {
	t.Helper()
	events := make(chan Event, 16)
	c := New(save, func(id string, event Event) {
		if id != "session" {
			t.Errorf("Wrong session id %s", id)
		}
		events <- event
	})
	t.Cleanup(func() { c.Close() })
	o := Options{ClientID: "test-client", BrokerID: "test-broker", Username: "user", Password: "pass", Clean: true}
	if err := c.Connect("session", "mqtt://"+ln.Addr().String(), o); err != nil {
		t.Fatal(err)
	}
	return c, events
}

func TestWireSession(t *testing.T) {
	store, err := storage.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	ln := listener(t)
	client, events := start(t, ln, store.Append)
	conn := accept(t, ln)
	connect := read[*packets.ConnectPacket](t, conn)
	if connect.ProtocolVersion != 4 || !connect.CleanSession || connect.ClientIdentifier != "test-client" ||
		connect.Username != "user" || string(connect.Password) != "pass" {
		t.Fatalf("Unexpected CONNECT packet %v", connect)
	}
	sub := Command{Type: "subscribe", Topic: "sensor/+", QoS: 2}
	if err := client.Execute("session", sub); err == nil {
		t.Fatal("Accepted a command before CONNACK")
	}
	write(t, conn, 0x20, 2, 0, 0)
	if e := wait(t, events); e.Type != "connected" {
		t.Fatal(e)
	}
	if err := client.Disconnect("stale"); err != nil {
		t.Fatal(err)
	}
	if err := client.Execute("stale", sub); err == nil {
		t.Fatal("Sent a stale command to another session")
	}

	for _, granted := range []byte{0x80, 2} {
		result := execute(client, sub)
		p := read[*packets.SubscribePacket](t, conn)
		if len(p.Topics) != 1 || p.Topics[0] != sub.Topic || p.Qoss[0] != sub.QoS {
			t.Fatal(p)
		}
		write(t, conn, 0x90, 3, byte(p.MessageID>>8), byte(p.MessageID), granted)
		if err := wait(t, result); (err != nil) != (granted == 0x80) {
			t.Fatalf("SUBACK %d returned %v", granted, err)
		}
	}
	pub := Command{Type: "publish", Topic: "sensor/a", Payload: "温度", QoS: 2}
	result := execute(client, pub)
	p := read[*packets.PublishPacket](t, conn)
	if p.TopicName != pub.Topic || string(p.Payload) != pub.Payload || p.Qos != pub.QoS {
		t.Fatal(p)
	}
	write(t, conn, 0x50, 2, byte(p.MessageID>>8), byte(p.MessageID))
	if read[*packets.PubrelPacket](t, conn).MessageID != p.MessageID {
		t.Fatal("PUBREL id mismatch")
	}
	write(t, conn, 0x70, 2, byte(p.MessageID>>8), byte(p.MessageID))
	if err := wait(t, result); err != nil {
		t.Fatal(err)
	}

	// Deliver the published payload and a binary record at QoS 1.
	p.Qos = 1
	for i, payload := range [][]byte{p.Payload, {0xff, 0x80}} {
		p.MessageID, p.Payload = uint16(i+1), payload
		if err := p.Write(conn); err != nil {
			t.Fatal(err)
		}
		if read[*packets.PubackPacket](t, conn).MessageID != p.MessageID {
			t.Fatal("PUBACK id mismatch")
		}
	}
	result = execute(client, Command{Type: "unsubscribe", Topic: sub.Topic})
	unsub := read[*packets.UnsubscribePacket](t, conn)
	if len(unsub.Topics) != 1 || unsub.Topics[0] != sub.Topic {
		t.Fatal(unsub)
	}
	write(t, conn, 0xb0, 2, byte(unsub.MessageID>>8), byte(unsub.MessageID))
	if err := wait(t, result); err != nil {
		t.Fatal(err)
	}

	result = execute(client, pub)
	read[*packets.PublishPacket](t, conn)
	if err := client.Disconnect("session"); err != nil {
		t.Fatal(err)
	}
	if err := wait(t, result); err == nil {
		t.Fatal("Acknowledged a publish abandoned on disconnect")
	}
	page, err := store.Read(storage.LogQuery{Limit: 10})
	if err != nil || len(page.Rows) != 2 {
		t.Fatalf("Expected two messages on disk after disconnect: %v, %v", page, err)
	}
	binary, text := page.Rows[0], page.Rows[1]
	if binary.Payload != "/4A=" || binary.Encoding != "base64" || text.Payload != pub.Payload ||
		text.BrokerID != "test-broker" || text.Topic != pub.Topic || text.QoS != 1 || text.Timestamp <= 0 {
		t.Fatalf("Unexpected records %+v", page.Rows)
	}
}

func TestReconnectAndStorageFailure(t *testing.T) {
	ln := listener(t)
	diskErr := errors.New("disk full")
	client, events := start(t, ln, func([]storage.Message) error { return diskErr })
	conn := accept(t, ln)
	read[*packets.ConnectPacket](t, conn)
	write(t, conn, 0x20, 2, 0, 0)
	if e := wait(t, events); e.Type != "connected" {
		t.Fatal(e)
	}
	conn.Close()
	if e := wait(t, events); e.Type != "closed" || !e.Reconnecting {
		t.Fatal(e)
	}
	conn = accept(t, ln)
	read[*packets.ConnectPacket](t, conn)
	write(t, conn, 0x20, 2, 0, 0)
	if e := wait(t, events); e.Type != "connected" {
		t.Fatal(e)
	}
	write(t, conn, 0x30, 4, 0, 1, 'a', 'b')
	if e := wait(t, events); e.Type != "error" || !strings.Contains(e.Message, diskErr.Error()) {
		t.Fatal(e)
	}
	if !errors.Is(client.Close(), diskErr) {
		t.Fatal("Storage failure was not reported")
	}
}

func TestRejectedConnection(t *testing.T) {
	ln := listener(t)
	_, events := start(t, ln, nil)
	conn := accept(t, ln)
	read[*packets.ConnectPacket](t, conn)
	write(t, conn, 0x20, 2, 0, packets.ErrRefusedBadUsernameOrPassword)
	if e := wait(t, events); e.Type != "error" || !strings.Contains(e.Message, "password") {
		t.Fatal(e)
	}
	if e := wait(t, events); e.Type != "closed" || e.Reconnecting {
		t.Fatal("Unexpected retry after credentials were rejected", e)
	}
}

func TestSwitchDuringHandshake(t *testing.T) {
	ln := listener(t)
	client, events := start(t, ln, nil)
	old := accept(t, ln)
	read[*packets.ConnectPacket](t, old)
	if err := client.Connect("session", "mqtt://"+ln.Addr().String(), Options{ClientID: "test-client", Clean: true}); err != nil {
		t.Fatal(err)
	}
	old.SetReadDeadline(time.Now().Add(time.Second))
	if _, err := old.Read(make([]byte, 1)); !errors.Is(err, io.EOF) {
		t.Fatalf("Expected old socket to close before CONNACK, got %v", err)
	}
	conn := accept(t, ln)
	read[*packets.ConnectPacket](t, conn)
	write(t, conn, 0x20, 2, 0, 0)
	if e := wait(t, events); e.Type != "connected" {
		t.Fatal(e)
	}
}

func TestValidation(t *testing.T) {
	for _, raw := range []string{"tcp://broker", "file:///tmp/x", "ws://:123", "wss://host:65536", "mqtt://host:0"} {
		if _, err := brokerURL(raw); err == nil {
			t.Errorf("Accepted invalid broker URL %q", raw)
		}
	}
	for _, topic := range []string{"", "a/b+", "a/#/b", "a\x00b", strings.Repeat("a", 65536)} {
		if validTopic(topic, true) {
			t.Errorf("Accepted invalid topic of length %d", len(topic))
		}
	}
	if !validTopic("a/+/#", true) || validTopic("a/+/#", false) || !validTopic("//", false) {
		t.Fatal("Topic validation did not distinguish filters from publish topics")
	}
}

func TestTransports(t *testing.T) {
	for _, scheme := range []string{"ws", "mqtts", "wss"} {
		t.Run(scheme, func(t *testing.T) {
			accepted := make(chan net.Conn, 1)
			server := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.URL.RequestURI() != "/mqtt?tenant=A" {
					t.Errorf("Unexpected WS path %s", r.URL)
				}
				ws, err := websocket.Accept(w, r, &websocket.AcceptOptions{Subprotocols: []string{"mqtt"}})
				if err != nil {
					t.Error(err)
					return
				}
				if ws.Subprotocol() != "mqtt" {
					t.Error("Incorrect WS subprotocol")
				}
				accepted <- websocket.NetConn(t.Context(), ws, websocket.MessageBinary)
			}))
			if scheme == "ws" {
				server.Start()
			} else {
				server.StartTLS()
			}
			defer server.Close()
			var ln net.Listener
			raw := scheme + "://" + server.Listener.Addr().String() + "/mqtt?tenant=A"
			if scheme == "mqtts" {
				ln = tls.NewListener(listener(t), server.TLS)
				raw = "mqtts://" + ln.Addr().String()
			}
			ctx, cancel := context.WithCancelCause(t.Context())
			defer cancel(nil)
			var received []storage.Message
			s := &session{id: "session", cancel: cancel, done: make(chan struct{})}
			s.recorder.save = func(batch []storage.Message) error {
				received = append(received, batch...)
				return nil
			}
			client := &Client{current: s}
			u, err := brokerURL(raw)
			if err != nil {
				t.Fatal(err)
			}
			opts := s.clientOptions(u, Options{ClientID: "test", Clean: true})
			if scheme != "ws" {
				roots := x509.NewCertPool()
				roots.AddCert(server.Certificate())
				opts.SetTLSConfig(&tls.Config{RootCAs: roots})
			}
			events := make(chan Event, 4)
			go s.run(ctx, opts, func(e Event) { events <- e })
			defer client.Close()
			var conn net.Conn
			if ln != nil {
				conn = accept(t, ln)
			} else {
				conn = wait(t, accepted)
			}
			defer conn.Close()
			conn.SetDeadline(time.Now().Add(5 * time.Second))
			read[*packets.ConnectPacket](t, conn)
			write(t, conn, 0x20, 2, 0, 0)
			if e := wait(t, events); e.Type != "connected" {
				t.Fatal(e)
			}
			pub := Command{Type: "publish", Topic: "echo", Payload: scheme}
			if err := client.Execute("session", pub); err != nil {
				t.Fatal(err)
			}
			p := read[*packets.PublishPacket](t, conn)
			if p.Qos != 0 || p.TopicName != pub.Topic || string(p.Payload) != pub.Payload {
				t.Fatal(p)
			}
			p.Qos, p.MessageID = 1, 1
			if err := p.Write(conn); err != nil {
				t.Fatal(err)
			}
			read[*packets.PubackPacket](t, conn)
			if err := client.Flush(); err != nil || len(received) != 1 || received[0].Payload != scheme {
				t.Fatalf("Message round trip failed: %v, %v", received, err)
			}
			if err := client.Close(); err != nil {
				t.Fatal(err)
			}
		})
	}
}
