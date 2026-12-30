# 音频素材说明

本目录包含 2 个不同格式的原创音频素材，均由 `tools/generate-assets.mjs` 用代码合成
（与播放器内置演示曲目同源的旋律与和声，无任何第三方采样），可自由使用，无版权风险。

| 文件 | 格式 | 时长 | 说明 |
| --- | --- | --- | --- |
| `starlight-theme.wav` | WAV（PCM 16-bit / 44.1kHz / 立体声） | 16 s | 《星空下的旋律》节选，BPM 84，正弦波主旋律 + 和弦铺底 |
| `neon-rain-theme.mp3` | MP3（128 kbps / 44.1kHz / 立体声，LAME 编码） | 17.8 s | 《霓虹雨夜》，BPM 108，三角波主旋律 + 和弦铺底 |

## 重新生成

```bash
cd tools
npm install        # 安装 lamejs（仅生成 MP3 时需要）
cd ..
node tools/generate-assets.mjs
```

## 验证播放效果

打开播放器后点击「打开文件」或直接把两个文件拖进窗口，即可分别验证 WAV 与 MP3 的解码播放、
进度条、跳转与自动下一首功能（二者格式不同，可覆盖两种解码路径）。
