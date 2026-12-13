import type { ReactNode } from 'react'
import { Group, Panel, Separator } from 'react-resizable-panels'
export { Group, Panel, Separator, usePanelRef } from 'react-resizable-panels'

// Standard workspaces grow with their content. Only the code editor and its
// terminal need a fixed-height split.
export function WorkspaceColumns({ primary, children, className = '' }: {
  primary: ReactNode
  children: ReactNode
  className?: string
}) {
  const inspector = <div className="workspace-inspector">{children}</div>
  return <div className={'workspace-columns ' + className}>
      <Group orientation="horizontal" className="workspace-panes">
        <Panel defaultSize="64%" minSize="45%" className="workspace-pane">
          {primary}
        </Panel>
        <Separator />
        <Panel defaultSize="36%" minSize={332} maxSize="52%" className="workspace-pane">
          {inspector}
        </Panel>
      </Group>
  </div>
}
