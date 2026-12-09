// Shared by the router and the AI panel: whether the case log opens docked beside the page. The router needs the answer before the page
// renders so the page reserves the dock's room from its first paint (setting it later would shift the whole page).
export const WIDE = 1100 // at this width and up the open panel docks; below it the panel floats over the page
export const OPEN_KEY = 'mmm_agent_open' // sessionStorage: '1' open, '0' closed; unset means "open when there is room"
export const DOCK_CLASS = 'has-agent-panel'

export function initialOpen() {
  try {
    const saved = sessionStorage.getItem(OPEN_KEY)
    if (saved === '1') return true
    if (saved === '0') return false
  } catch {
    // storage blocked: fall through to the width default
  }
  return typeof window !== 'undefined' && window.innerWidth >= WIDE
}

export const dockedNow = (open) => open && typeof window !== 'undefined' && window.innerWidth >= WIDE
