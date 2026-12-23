package mqttclient

import (
	"encoding/base64"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/Swkings/MQTT-Nexus/internal/storage"
	mqtt "github.com/eclipse/paho.mqtt.golang"
)

// Paho calls the default handler in delivery order. A full batch blocks that
// handler until the write finishes, bounding memory when the disk is slow.
type recorder struct {
	brokerID string
	save     func([]storage.Message) error
	fail     func(error)

	mu     sync.Mutex
	batch  []storage.Message
	bytes  int
	timer  *time.Timer
	closed bool
	err    error
}

func (r *recorder) receive(_ mqtt.Client, packet mqtt.Message) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.closed || r.err != nil {
		return
	}
	row := storage.Message{
		BrokerID: r.brokerID, Timestamp: time.Now().UnixMilli(),
		Topic: packet.Topic(), QoS: packet.Qos(),
	}
	if payload := packet.Payload(); utf8.Valid(payload) {
		row.Payload = string(payload)
	} else {
		row.Payload = base64.StdEncoding.EncodeToString(payload)
		row.Encoding = "base64"
	}
	r.batch = append(r.batch, row)
	r.bytes += len(row.Payload) + len(row.Topic) + len(row.BrokerID) + 128
	if r.bytes >= 256*1024 || len(r.batch) >= 512 {
		r.write()
	} else if r.timer == nil {
		r.timer = time.AfterFunc(30*time.Millisecond, func() { r.flush() })
	}
}

func (r *recorder) flush() error {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.write()
}

func (r *recorder) close() error {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.closed = true
	return r.write()
}

func (r *recorder) write() error {
	if r.timer != nil {
		r.timer.Stop()
		r.timer = nil
	}
	if len(r.batch) != 0 {
		r.err = r.save(r.batch)
		r.batch = nil
		r.bytes = 0
		if r.err != nil {
			r.fail(r.err)
		}
	}
	return r.err
}
