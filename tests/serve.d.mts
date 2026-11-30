export function startSite(directory?: string, port?: number): Promise<{
  url: string
  switchBuild: (directory: string) => void
  close: () => Promise<void>
}>
