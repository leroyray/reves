import { FiltersEngine } from '@ghostery/adblocker'

// Runs in its own process: reading the lists takes long enough to freeze the window
const { parentPort } = process
parentPort.on('message', ({ data }: { data: string }) => {
  // Without support for rewriting pages, those rules would only take up memory
  parentPort.postMessage(FiltersEngine.parse(data, { enableHtmlFiltering: false }).serialize())
})
