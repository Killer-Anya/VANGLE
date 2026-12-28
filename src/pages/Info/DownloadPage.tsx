import { Link } from 'react-router-dom';
import { Icon } from '@/app/Icon';
import s from './InfoPage.module.css';

export function DownloadPage() {
  return <article className={s.manual}>
    <header className={s.manualHead}>
      <h1>安装与离线使用</h1>
      <Link to="/docs" className={s.launch}>使用指南 <Icon name="right" size={16}/></Link>
    </header>
    <div className={s.manualGrid}>
      <aside className={s.manualAside}>
        <h2>离线训练前</h2>
        <p>先联网打开应用，选一段短视频完成一次绑骨。断网后重新打开页面，确认能正常回放和分析。</p>
        <p>更换浏览器、模型档位或清理缓存后，可能需要重新联网加载。训练记录只在当前浏览器保存，请另外备份视频与 JSON。</p>
      </aside>
      <div className={s.chapters}>
        <section>
          <h2>在手机上安装</h2>
          <p>用手机浏览器打开托管在 HTTPS 地址上的 VANGLE。在浏览器的分享或菜单中选择「添加到主屏幕」或「安装应用」。如果没有这些选项，可以直接在浏览器里使用。</p>
          <p>绑骨会使用设备算力。切到后台或锁屏可能中断处理，请保持页面在前台。</p>
        </section>
        <section>
          <h2>在电脑上安装</h2>
          <p>使用支持安装网页应用的浏览器，打开 HTTPS 站点或电脑上的本地预览地址，在地址栏或菜单中选择安装。手机无法直接访问电脑上的 127.0.0.1 地址。</p>
        </section>
        <section>
          <h2>离线可以做什么？</h2>
          <p>正式构建的应用会缓存界面资源，使用模型时再缓存对应文件。缓存完整后，可以离线剪辑、绑骨、回顾、标注和导出。首次加载新模型、检查更新或获取可选 AI 报价需要网络。</p>
        </section>
        <section className={s.answers}>
          <h2>开发者说明</h2>
          <details>
            <summary>从本机源码运行</summary>
            <p>在 VANGLE 项目目录中使用 Node.js 22.13 或更新版本。已有模型时直接安装依赖并启动。重新生成权重时需准备 Python 3.11、numpy、flatbuffers 和 ai-edge-litert，具体步骤见 MODEL.md。</p>
            <pre className={s.code}>{`npm install
npm run models
npm run copy-wasm
npm run dev`}</pre>
            <p>开发模式不启用离线缓存。要验证离线使用，请先停止开发服务，再构建和预览。</p>
            <pre className={s.code}>{`npm run build
npm run preview`}</pre>
            <p>可选 AI 网关通过 <code>npm run server</code> 启动，付费 AI 默认关闭。本机绑骨不依赖网关。</p>
          </details>
          <details>
            <summary>部署时需要哪些文件？</summary>
            <p>本机姿态推理使用 LiteRT.js 和 WebAssembly，在 CPU 上运行。部署整个 dist 目录，保留模型和运行文件的相对路径。</p>
            <p>构建前检查 <code>public/models/pose/</code> 中的检测器及身体点模型（.tflite），以及 <code>public/models/litert/</code> 中的 JavaScript 和 WASM 文件。缺少文件时分别运行 <code>npm run models</code> 和 <code>npm run copy-wasm</code>，再重新构建。</p>
          </details>
        </section>
        <div className={s.manualLinks}>
          <Link to="/">动作分析 <Icon name="right" size={15}/></Link>
          <Link to="/legal/licenses">第三方许可 <Icon name="right" size={15}/></Link>
        </div>
      </div>
    </div>
  </article>;
}
