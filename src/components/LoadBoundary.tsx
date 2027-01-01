import { Component, type ReactNode } from 'react'

interface Props {
  /** Shown above the message, such as a title. */
  header?: ReactNode
  /** Shown below it, such as a way back. */
  back?: ReactNode
  /** Called on Try again, for what else failed to load with it. */
  onRetry?: () => void
  children: ReactNode
}

/** Shows a message in place of what is in it when that fails to load, where React would leave the page blank. */
export default class LoadBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError = () => ({ failed: true })

  retry = () => {
    this.props.onRetry?.()
    this.setState({ failed: false })
  }

  render() {
    const { header, back, children } = this.props
    if (!this.state.failed) return children
    return (
      <>
        {header}
        <p role="alert">This could not be loaded.</p>
        <button type="button" className="btn btn-primary btn-block" onClick={this.retry}>
          Try again
        </button>
        {back}
      </>
    )
  }
}
