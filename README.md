<h1 align="center">
  <img src="docs/fig/banner.svg" alt="MQTT Nexus" width="100%">
</h1>

<p align="center">
  <strong>An MQTT 3.1.1 client for Windows, macOS and Linux</strong><br>
  Chart live JSON fields, compare consecutive messages and test commands on your own broker.
</p>

<p align="center">
  <a href="https://github.com/Swkings/MQTT-Nexus/releases"><strong>Download</strong></a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="docs/GUIDE.md">Guide</a> ·
  <a href="README.zh-CN.md">中文</a>
</p>

<a href="docs/fig/dataview.png"><img src="docs/fig/dataview.png" width="100%" alt="MQTT Nexus showing the topic tree, a live JSON payload and three charts for temperature, motor speed and load"></a>

Pick a topic and click the chart icon beside a JSON field. On line 4, you can see how the motor's temperature, speed and load change together.

## Quick start

1. Open **Brokers → Add broker** and connect to a test broker where you can publish and subscribe.
2. In **Publish → Custom**, enter `demo/line-4/events`. Send `{"state":"running","rpm":1360}`, then `{"state":"cooling","rpm":960}`. MQTT Nexus subscribes to the topic first if needed.
3. Choose **Split** in the preview to compare both messages. Click the chart icon beside `rpm` and send another reading to watch the line move.

The desktop app supports `mqtt://`, `mqtts://`, `ws://` and `wss://`. The [browser app](docs/GUIDE.md#development) uses WebSockets only. All screenshots show the browser app with sample data from a local broker.

## See what changed between messages

When line 4 switches from `running` to `cooling`, the fan setting jumps from **20% to 85%** while the motor slows down. **Split** highlights each change against the previous message on the same topic. Use the field filter to isolate just the values you care about.

<a href="docs/fig/compare.png"><img src="docs/fig/compare.png" width="100%" alt="Split view highlighting the change in cooling mode, fan setting, RPM and temperature between two telemetry messages"></a>

## Search saved messages offline

When did cooling start? In **History**, filter by broker, topic and local time, then expand a saved message. Cycle 1878 still reports `running`. The next reading shows `cooling` and a drop from 1,360 to 960 RPM.

<a href="docs/fig/history.png"><img src="docs/fig/history.png" width="100%" alt="History results for plant/line-4/events with cycle 1879 expanded above the previous running state"></a>

## Test a command

Edit a payload beside the latest message, format JSON with **Alt+Shift+F** and choose QoS 0, 1 or 2. At QoS 1 or 2, the broker confirms receipt. Check the device's telemetry topic to verify the effect.

<a href="docs/fig/publish.png"><img src="docs/fig/publish.png" width="100%" alt="Publish editor with a set_speed command, an inline comparison of the new RPM and ramp time, and a QoS 2 broker acknowledgement"></a>

## Generate code from a JSON payload

Click the code icon on the latest message to turn a JSON object or array into data structures for **Go, Python, TypeScript, Java or C++**. The same speed command becomes a Go struct with nested target and parameter types.

<a href="docs/fig/code.png"><img src="docs/fig/code.png" width="100%" alt="Generated Go types Command, CommandTarget and CommandParameters with JSON field tags"></a>

## Organize brokers and subscriptions

Save connections for different environments and choose which ones appear in the sidebar. Hiding a broker keeps its subscriptions and history. Reuse saved filters across brokers or subscribe to a whole branch with `plant/line-4/#`.

<a href="docs/fig/dashboard.png"><img src="docs/fig/dashboard.png" width="100%" alt="Broker manager with four of seven saved connections visible in the sidebar and three active subscriptions"></a>

## Keep a local message log

MQTT Nexus saves incoming messages as **JSONL** files by broker and topic. Set file rotation thresholds and choose how long to keep logs. The default is seven days from each file's last write. Clearing the live view leaves saved files intact.

<a href="docs/fig/storage.png"><img src="docs/fig/storage.png" width="100%" alt="Browser message storage settings showing the file size, minimum message count and seven-day retention period"></a>

## Documentation

- [User guide](docs/GUIDE.md) · [Connection settings](docs/GUIDE.md#connect-to-a-broker) · [Storage and retention](docs/GUIDE.md#message-storage) · [Desktop upgrades](docs/GUIDE.md#desktop-profiles)
- [Build from source](docs/GUIDE.md#development) · [Packaging](docs/GUIDE.md#build-and-distribution) · [Publishing](docs/GUIDE.md#publishing)
- [安装指南](docs/INSTALL.md) · [在线安装](docs/ONLINE_INSTALL.md) · [Windows 安装](docs/WINDOWS_INSTALL.md) · [快速参考](docs/QUICK_REFERENCE.md)

[Report an issue](https://github.com/Swkings/MQTT-Nexus/issues) or open a pull request. Please redact credentials and private payloads from examples.

MIT License
