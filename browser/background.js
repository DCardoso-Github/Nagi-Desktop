chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })

// Only Nagi's isolated content script can request these two actions. Never expose the host to a page.
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (
    sender.id !== chrome.runtime.id ||
    !sender.tab ||
    sender.frameId !== 0 ||
    !/^https?:\/\//.test(sender.url || '') ||
    msg?.channel !== 'nagi-hover' ||
    !['capture', 'lookup'].includes(msg.request?.op)
  )
    return
  chrome.runtime
    .sendNativeMessage('local.nagi.immersao', msg.request)
    .then(reply, () => reply({ error: 'Abra o Nagi e conecte o Edge em Configurações.' }))
  return true
})
