import { Component, Suspense, type ReactNode } from "react";

/** Key by route so a suspended destination cannot keep the prior page's effects alive. */
export class PageBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (this.state.failed) return <section role="alert">
      <h1>页面暂时无法打开</h1>
      <p>可以从导航打开其他页面，或重新加载。重新加载会清除尚未保存的表单内容。</p>
      <button type="button" className="btn" onClick={() => location.reload()}>重新加载</button>
    </section>;
    return <Suspense fallback={<section role="status" aria-live="polite">正在打开页面…</section>}>
      {this.props.children}
    </Suspense>;
  }
}
