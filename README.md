# 同安家园 · 装甲突击 (Tongan Armored Mobile)

基于武汉同安家园 3D 地图与 4 辆装甲载具模型构建的 **iPhone Safari / PWA 触控 3D 装甲对战游戏**（Three.js + Vite + 本地 Draco 解码，零外部 CDN 依赖）。

## 在线游玩（iPhone Safari）

- **GitHub Pages**：`https://jameswh2023.github.io/tongan-armored-mobile/`
- 在 iPhone Safari 打开后，点击底部分享 → **「添加到主屏幕」**，横屏游玩可获得全屏触控体验。

## 玩法与特性

- **4 辆独立建模装甲载具**：主战坦克 MBT（120mm 主炮）、六轮突击战车 6×6、八轮装甲步战 8×8、履带步兵战车 IFV（独立炮塔旋转、炮管俯仰与后坐）。
- **双模式**：波次突击（迎战 AI 装甲编队 + 掉落维修包）与自由破拆（撞毁小区东南门道闸、路灯、路障、临街商铺雨棚与砖墙）。
- **iPhone 双拇指触控**：左手虚拟摇杆驾驶，右屏滑动瞄准，右手大开火键（带装填进度环）、4.0× 光学炮镜、目标锁定、AP 穿甲弹 / HE 高爆破拆弹切换、画质一键切换（高画质 / 流畅 60FPS）。
- **本地离线资源**：Draco 压缩 3D 地图与载具模型（约 2.2 MB）+ 8 组原声合成武器/破拆音效。

## 本地与 Windows 桌面版运行

```bash
npm install
npm run dev      # 开发模式 (0.0.0.0:8080)
npm run build    # 构建生产包 dist/
npm run preview  # 局域网预览 (0.0.0.0:8080)
npm run desktop  # Windows 独立无边框桌面窗口启动 (自动开启键鼠模式)
```

- **Windows 键鼠操控**：`WASD` 驾驶转向，点击画面锁定鼠标瞄准，左键/空格开火，右键/`Shift`/滚轮切换 4.0× 光学炮镜，`F` 自动锁定敌军，`1`/`2` 切换 AP/HE 弹种，`R` 应急抢修，`Esc` 暂停。
