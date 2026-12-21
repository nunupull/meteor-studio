import React, { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
  copied: boolean;
}

function redact(text: string): string {
  return text
    .replace(/\b(?:sk-proj-|sk-svcacct-|sk-ant-|sk-)[A-Za-z0-9_-]{12,}\b/g, '[REDACTED_KEY]')
    .replace(/[A-Za-z]:[\\/]Users[\\/][^\\/\s"':]+/gi, '<USER_HOME>');
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '', copied: false };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { hasError: true, message: redact(error?.message || '界面渲染出现异常') };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    this.setState({
      message: redact([error?.message || '', info?.componentStack || ''].filter(Boolean).join('\n')),
    });
  }

  render(): ReactNode {
    if (!this.state.hasError) return this.props.children;
    return (
      <div style={{ padding: 24, maxWidth: 520, margin: '40px auto', fontFamily: 'system-ui, sans-serif' }}>
        <h2 style={{ margin: '0 0 8px' }}>界面渲染出现异常</h2>
        <p style={{ margin: '0 0 12px', opacity: 0.8 }}>
          音频预设与配置未受影响，你可以尝试重新加载界面或复制脱敏后的诊断信息。
        </p>
        <pre style={{ padding: 12, borderRadius: 6, background: 'rgba(128,128,128,0.12)', overflow: 'auto', fontSize: 12 }}>
          {this.state.message}
        </pre>
        <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
          <button type="button" onClick={() => this.setState({ hasError: false, message: '', copied: false })}>
            重新加载界面
          </button>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(this.state.message).then(() => this.setState({ copied: true })).catch(() => {});
            }}
          >
            {this.state.copied ? '已复制诊断信息' : '复制脱敏诊断信息'}
          </button>
        </div>
      </div>
    );
  }
}
