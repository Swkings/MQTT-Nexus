//go:build smoke

package main

import (
	_ "embed"
	"fmt"
	"net"
	"os"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/Swkings/MQTT-Nexus/internal/appinfo"
	"github.com/Swkings/MQTT-Nexus/internal/profile"
	"github.com/eclipse/paho.mqtt.golang/packets"
	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

//go:embed frontend/tests/desktop-smoke.js
var exerciseUI string

// Wails records the process main thread during init. testing runs each test on
// another goroutine, so dispatch the native application loop back to TestMain.
var mainThread = make(chan func())

func TestMain(m *testing.M) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	done := make(chan int)
	go func() { done <- m.Run() }()
	for {
		select {
		case run := <-mainThread:
			run()
		case code := <-done:
			os.Exit(code)
		}
	}
}

// This test needs a desktop session. Only the test binary includes the UI driver.
func TestDesktopSmoke(t *testing.T) {
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	dir := t.TempDir()
	prefs, err := profile.Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	brokers := fmt.Sprintf(`[{
		"id":"loop","name":"Loopback","clientId":"desktop-test","protocol":"mqtt",
		"host":"127.0.0.1","port":%d,"path":"/",
		"subscriptions":["/#","#","/nexus/initial"],"favoriteTopics":["#"]
	}]`, listener.Addr().(*net.TCPAddr).Port)
	if err := prefs.Set(map[string]string{
		"mqtt_brokers": brokers,
		"mqtt_saved_topic_templates": `[
			{"id":"narrow","alias":"Narrow","topics":["/nexus/+","other/#"]},
			{"id":"twin","alias":"Twin","topics":["/nexus/+","other/#"]},
			{"id":"root","alias":"Root","topics":["/#"]},
			{"id":"path","alias":"/mqtt_backend/#","topics":["/#"]}
		]`,
	}); err != nil {
		t.Fatal(err)
	}

	info, err := appinfo.Read(metadata)
	if err != nil {
		t.Fatal(err)
	}
	// Keep update checks offline even though the smoke test uses production assets.
	info.Version = ""
	info.ProductIdentifier = fmt.Sprintf("com.mqtt-nexus.test%d", os.Getpid())
	finished := make(chan error)
	completed := make(chan string, 1)
	mainThread <- func() {
		app, window := newDesktop(dir, info)
		result := make(chan string, 2)
		manual := make(chan struct{})
		drop := make(chan struct{})
		history := make(chan struct{}, 2)
		app.Event.On("smoke:manual", func(*application.CustomEvent) {
			close(manual)
			app.Event.Emit("smoke:ready")
		})
		app.Event.On("smoke:drop", func(*application.CustomEvent) { close(drop) })
		app.Event.On("smoke:history", func(*application.CustomEvent) { history <- struct{}{} })
		app.Event.On("smoke:result", func(event *application.CustomEvent) {
			result <- fmt.Sprint(event.Data)
		})
		window.OnWindowEvent(events.Common.WindowRuntimeReady, func(*application.WindowEvent) {
			t.Log("Wails runtime ready")
			window.ExecJS(exerciseUI)
		})
		go func() {
			if err := echoMQTT(listener, manual, drop, history); err != nil {
				result <- err.Error()
				return
			}
			result <- "ok"
		}()
		go func() {
			// Both the WebView and the broker must finish their assertions.
			deadline := time.After(30 * time.Second)
			for range 2 {
				select {
				case <-app.Context().Done():
					return
				case message := <-result:
					if message != "ok" {
						completed <- message
						app.Quit()
						return
					}
				case <-deadline:
					completed <- "Wails WebView or MQTT broker timed out"
					app.Quit()
					return
				}
			}
			completed <- "ok"
			app.Quit()
		}()
		finished <- app.Run()
	}
	if err := <-finished; err != nil {
		t.Fatal(err)
	}
	select {
	case message := <-completed:
		if message != "ok" {
			t.Fatal(message)
		}
	default:
		t.Fatal("desktop closed before WebView checks completed")
	}
	saved, err := profile.Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	values := saved.Values()
	if !strings.Contains(values["mqtt_nexus_theme"], "transparent") ||
		!strings.Contains(values["mqtt_saved_hosts"], "本机") || values["mqtt_brokers"] != "[]" {
		t.Fatal("incomplete configuration import", values)
	}
}

// Exercise a network drop, explicit topic selection and a manual reconnect.
func echoMQTT(listener net.Listener, manual, drop, history <-chan struct{}) error {
	for _, probe := range []string{"/outside", "/nexus/initial", ""} {
		conn, err := listener.Accept()
		if err != nil {
			return err
		}
		err = checkSession(conn, manual, drop, history, probe)
		conn.Close()
		if err != nil {
			return err
		}
	}
	return nil
}

func checkSession(conn net.Conn, manual, drop, history <-chan struct{}, probe string) error {
	conn.SetDeadline(time.Now().Add(30 * time.Second))
	packet, err := packets.ReadPacket(conn)
	if err != nil {
		return err
	}
	login, ok := packet.(*packets.ConnectPacket)
	if !ok || !login.CleanSession || login.ProtocolVersion != 4 || login.ClientIdentifier != "desktop-test" {
		return fmt.Errorf("expected a clean MQTT 3.1.1 connection, got %v", packet)
	}
	if _, err = conn.Write([]byte{0x20, 2, 0, 0}); err != nil {
		return err
	}
	pending := map[string]bool{"/nexus/initial": true, "/nexus/+": true, "/mqtt_backend/#": true}
	if probe == "/outside" {
		pending = map[string]bool{"/nexus/initial": true, "/#": true}
	} else if probe == "/nexus/initial" {
		pending = map[string]bool{"/nexus/initial": true}
	}
	published := false
	for {
		packet, err := packets.ReadPacket(conn)
		if err != nil {
			return err
		}
		switch p := packet.(type) {
		case *packets.SubscribePacket:
			if len(p.Topics) != 1 || !pending[p.Topics[0]] {
				return fmt.Errorf("unexpected subscription %v, pending %v", p.Topics, pending)
			}
			if p.Topics[0] == "/#" {
				select {
				case <-manual:
				default:
					return fmt.Errorf("received /# before the user enabled it")
				}
			}
			delete(pending, p.Topics[0])
			_, err = conn.Write([]byte{0x90, 3, byte(p.MessageID >> 8), byte(p.MessageID), 0})
			if err == nil && len(pending) == 0 && probe != "" {
				message := packets.NewControlPacket(packets.Publish).(*packets.PublishPacket)
				message.TopicName, message.Payload = probe, []byte("probe "+probe)
				err = message.Write(conn)
				// Only quick/+ should be enabled, once, on the same connection.
				if probe == "/nexus/initial" {
					pending["quick/+"] = true
					probe = "quick/sample"
				}
				if err == nil && probe == "/outside" {
					select {
					case <-drop:
						return nil
					case <-time.After(10 * time.Second):
						return fmt.Errorf("WebView did not receive the wildcard probe")
					}
				}
			}
		case *packets.UnsubscribePacket:
			if probe != "quick/sample" || len(pending) != 0 || len(p.Topics) != 1 || p.Topics[0] != "quick/+" {
				return fmt.Errorf("unexpected unsubscribe %v", p.Topics)
			}
			_, err = conn.Write([]byte{0xb0, 2, byte(p.MessageID >> 8), byte(p.MessageID)})
			pending = map[string]bool{"/nexus/+": true, "/mqtt_backend/#": true}
			probe = "/mqtt_backend/status"
		case *packets.PublishPacket:
			if probe != "" || len(pending) != 0 || published || p.TopicName != "/nexus/smoke" || p.Qos != 0 || string(p.Payload) != "烟雾测试" {
				return fmt.Errorf("unexpected publish packet %v", p)
			}
			published = true
			if err := p.Write(conn); err != nil {
				return err
			}
			// Publish only after the WebView has measured the selected row in each order.
			for _, payload := range []string{"逆序刷新", "顺序刷新"} {
				select {
				case <-history:
					p.Payload = []byte(payload)
					if err := p.Write(conn); err != nil {
						return err
					}
				case <-time.After(10 * time.Second):
					return fmt.Errorf("WebView did not request %s", payload)
				}
			}
		case *packets.DisconnectPacket:
			if len(pending) != 0 || probe == "" && !published {
				return fmt.Errorf("incomplete session, pending %v, published %t", pending, published)
			}
			return nil
		default:
			return fmt.Errorf("unexpected packet %T", packet)
		}
		if err != nil {
			return err
		}
	}
}
