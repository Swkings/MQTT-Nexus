<h1 align="center">
  <img src="docs/fig/banner.svg" alt="MQTT Nexus" width="100%">
</h1>

<p align="center">
  <strong>适用于 Windows、macOS 和 Linux 的 MQTT 3.1.1 客户端</strong><br>
  实时查看 JSON 字段曲线，对比前后两条消息，向设备发送测试指令。
</p>

<p align="center">
  <a href="https://github.com/Swkings/MQTT-Nexus/releases"><strong>下载桌面版</strong></a> ·
  <a href="#快速上手">快速上手</a> ·
  <a href="docs/QUICK_REFERENCE.md">指南</a> ·
  <a href="README.md">English</a>
</p>

<a href="docs/fig/dataview.png"><img src="docs/fig/dataview.png" width="100%" alt="MQTT Nexus 工作区，左侧为订阅列表和主题树，中间为实时 JSON 消息，右侧为温度、转速和负载曲线"></a>

在主题树中选中一个主题，点击 JSON 字段旁的图表图标，就能同时观察 4 号产线的电机温度、转速和负载。

## 快速上手

1. 打开 **Brokers → Add broker**，连接一个有发布和订阅权限的测试 Broker。
2. 在 **Publish → Custom** 中输入主题 `demo/line-4/events`，依次发送 `{"state":"running","rpm":1360}` 和 `{"state":"cooling","rpm":960}`。如果还没有订阅该主题，MQTT Nexus 会先订阅再发送。
3. 在消息预览中点击 **Split** 查看两次读数的差异。点击 `rpm` 旁的图表图标，再发一条消息，观察转速曲线的变化。

桌面版支持 `mqtt://`、`mqtts://`、`ws://` 和 `wss://`。[网页版](docs/INSTALL.md#运行与打包)仅支持 WebSocket。所有截图均来自网页版，示例数据由本地测试 Broker 提供。

## 对比相邻两条消息，找出变化的字段

4 号产线从 `running` 切换到 `cooling`，风扇设定值从 **20% 升至 85%**，电机转速同时下降。**Split** 并排展示同一主题的前后两条消息，高亮变化的字段。消息太长时，点击漏斗图标，只看关注的字段。

<a href="docs/fig/compare.png"><img src="docs/fig/compare.png" width="100%" alt="Split 视图并排对比两条遥测消息，高亮冷却开关、风扇设定值、转速和温度的变化"></a>

## 离线查询历史消息

产线什么时候开始冷却？在 **History** 中选择 Broker 和具体主题，按本地时间筛选。展开记录可以看到，从第 1878 到第 1879 个周期，状态由运行切换到冷却，转速从 1360 降至 960 RPM。

<a href="docs/fig/history.png"><img src="docs/fig/history.png" width="100%" alt="按时间查询 plant/line-4/events 的历史记录，展开第 1879 个周期的冷却状态消息"></a>

## 发送测试指令，查看 Broker 确认

在最新消息旁编辑指令，按 **Alt+Shift+F** 格式化 JSON，选择 QoS 0、1 或 2 后发布。使用 QoS 1 或 2 时，可以看到 Broker 的接收确认。要验证设备是否执行了指令，再查看设备上报的遥测消息。

<a href="docs/fig/publish.png"><img src="docs/fig/publish.png" width="100%" alt="发布 set_speed 指令，左侧高亮目标转速和调速时间的变化，右侧显示 QoS 2 发布确认"></a>

## 从 JSON 消息生成代码

点击最新消息上方的代码图标，根据 JSON 对象或数组生成 **Go、Python、TypeScript、Java 或 C++** 数据结构。图中将上一条调速指令转换为 Go 结构体，保留了目标设备和指令参数的嵌套关系。

<a href="docs/fig/code.png"><img src="docs/fig/code.png" width="100%" alt="从调速指令生成带 JSON 标签的 Go 结构体 Command、CommandTarget 和 CommandParameters"></a>

## 管理不同环境的连接和订阅

保存多个 Broker，只把常用连接放在侧栏。隐藏连接会保留订阅和历史记录。常用的订阅规则可以跨 Broker 复用，也可以用 `plant/line-4/#` 一次订阅整条产线的主题。

<a href="docs/fig/dashboard.png"><img src="docs/fig/dashboard.png" width="100%" alt="Broker 管理页，七个已保存的连接中有四个显示在侧栏，当前连接有三条生效的订阅"></a>

## 自定义本地消息的保留时间

收到的消息按 Broker 和主题写入本地 **JSONL** 文件。可以调整单个文件的大小和消息条数阈值，也可以设置保留天数。默认从文件最后一次写入起保留七天，清空实时视图不会删除已保存的文件。

<a href="docs/fig/storage.png"><img src="docs/fig/storage.png" width="100%" alt="网页版消息存储设置，显示文件大小、最少消息条数和七天保留期限"></a>

## 文档

- [安装指南](docs/INSTALL.md) · [在线安装](docs/ONLINE_INSTALL.md) · [Windows 安装](docs/WINDOWS_INSTALL.md) · [应用内更新](docs/INSTALL.md#应用内更新)
- [侧栏与订阅](docs/QUICK_REFERENCE.md#侧栏与订阅) · [消息与历史](docs/QUICK_REFERENCE.md#消息与历史) · [开发与发布](docs/QUICK_REFERENCE.md) · [英文完整指南](docs/GUIDE.md)

欢迎[反馈问题](https://github.com/Swkings/MQTT-Nexus/issues)或提交 Pull Request。分享示例和截图前，请先移除凭据和私有消息内容。

MIT License
