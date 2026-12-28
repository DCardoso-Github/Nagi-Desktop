// Share one focus owner across the topmost dialog, keyboard, and gamepad.
// An edge (release then press) is required for every confirmation.
const editing='input,textarea,select,[contenteditable=true],[role=slider]'
const buttons='button:not(:disabled),summary,a[href],[tabindex="0"]'
const topLayer=()=>Array.from(document.querySelectorAll('dialog[open],[role=dialog]:not(dialog),[role=menu],.plan-question'))
  .filter(node=>node.getClientRects().length).pop()

export function moveFocus(scope,dir) {
  const list=Array.from(scope.querySelectorAll(buttons))
    .filter(b=>b.getClientRects().length && !b.closest('[inert],[hidden]') && getComputedStyle(b).visibility==='visible')
  let active=document.activeElement
  const poster=scope.querySelector('.ng-poster[aria-pressed=true]')
  if(!list.includes(active) && poster && (dir==='Left'||dir==='Right'))active=poster
  if(!list.includes(active)){
    const first=list.find(el=>el.matches('[data-ng-default],[aria-current=page],.ng-pick'))||list[0]
    first?.focus()
    return
  }
  // The catalog owns paging so a direction at a shelf edge can cross pages.
  if(active.matches('.hub-tile') && active.closest('.stream-hub')){
    const key=new KeyboardEvent('keydown',{key:'Arrow'+dir,cancelable:true})
    if(!active.dispatchEvent(key))return
  }
  if(dir==='Down' && active.closest('.hub-focus')){
    const tile=active.closest('.stream-hub')?.querySelector('.hub-tile[aria-current=true]')
    if(tile){tile.focus();return}
  }
  // Move between posters, skipping the two overlapping actions. Tab still
  // reaches the play and options buttons, and the pager handles page changes.
  if(active.matches('.ng-pick')&&active.closest('.ng-shelf-grid')){
    const grid=active.closest('.ng-shelf-grid')
    const covers=Array.from(grid.querySelectorAll('.ng-pick'))
    const columns=Number(getComputedStyle(grid).getPropertyValue('--shelf-cols'))||1
    const at=covers.indexOf(active),offset=({Up:-columns,Down:columns,Left:-1,Right:1})[dir]
    const pick=covers[at+offset]
    if(pick){
      pick.focus({preventScroll:true})
      pick.scrollIntoView({block:'nearest',inline:'nearest'})
      return
    }
    const jump=scope.querySelector('.ng-pagination button:'+(offset<0?'first-child':'last-child')+':enabled')
    if(jump&&(dir==='Left'||dir==='Right')){jump.click();return}
  }
  const center=b=>{
    const rect=b.getBoundingClientRect()
    return [rect.left+rect.width/2,rect.top+rect.height/2]
  }
  const axis=Number(dir==='Up'||dir==='Down')
  const sign=dir==='Left'||dir==='Up'?-1:1
  const from=center(active)
  let best=Infinity,target
  for(const b of list) {
    if(active.matches('.ng-pick')&&b.matches('.ng-play,.ng-options'))continue
    const point=center(b)
    const delta=sign*(point[axis]-from[axis])
    if(delta<8)continue
    const distance=delta+2*Math.abs(point[1-axis]-from[1-axis])
    if(distance<best){target=b;best=distance}
  }
  if(target){
    target.focus({preventScroll:true})
    target.scrollIntoView({block:'nearest',inline:'nearest'})
  }
}

export function padCommand(pad) {
  if(!pad)return ''
  const down=i=>pad.buttons[i]?.pressed
  if(down(9))return 'menu'
  if(down(1))return 'back'
  if(down(0))return 'ok'
  if(down(12)||pad.axes[1]<-.6)return 'Up'
  if(down(13)||pad.axes[1]>.6)return 'Down'
  if(down(14)||pad.axes[0]<-.6)return 'Left'
  if(down(15)||pad.axes[0]>.6)return 'Right'
  return ''
}

// Drawers are non-modal. While open, arrows belong to the drawer and must
// never fall through to seeking, the volume control or page changes.
const readerPanel=()=>document.querySelector('.reader[data-utilities] .reader-utilities') ||
  document.querySelector('.reader .reader-sheet, .reader .reader-cues, .reader .passage-preview, .room-preview:not([hidden])')

export function installFocus({menu,back}) {
  function command(key){
    const layer=topLayer()
    const hub=layer?.matches('.ng-hub')
    if(hub && (key==='menu'||key==='back'))return layer.dispatchEvent(new Event('cancel',{cancelable:true}))
    if(key==='menu'){if(!layer)menu();return}
    if(key==='back')return back()
    if(document.activeElement?.matches(editing))return
    const reader=!layer && document.querySelector('[data-ng-reader]')
    if(reader)window.dispatchEvent(new Event('nagi-wake-reader'))
    const sidebar=document.activeElement?.closest?.('#primary-menu')
    if(!layer && sidebar && key==='Right'){
      document.querySelector('main :is([data-ng-default],.ng-pick,button:not(:disabled))')?.focus()
      return
    }
    const scope=layer||sidebar||readerPanel()||reader||document.querySelector('.ng-home,.ng-catalog,.ng-study')||document.querySelector('main')||document
    if(key==='ok'){
      const current=document.activeElement
      if(scope.contains(current)&&current.matches('.ng-poster'))scope.querySelector('[data-ng-default]')?.focus()
      else if(scope.contains(current)&&current.matches(buttons))current.click()
      else scope.querySelector('[data-ng-default]:not(:disabled)')?.click()
    }else moveFocus(scope,key)
  }
  function keydown(e){
    if(e.isComposing || e.defaultPrevented || e.altKey || e.metaKey || e.target.closest?.(editing))return
    const hub=document.querySelector('dialog.ng-hub[open]')
    const menuKey=e.ctrlKey && e.shiftKey && e.key.toLowerCase()==='b'
    const layer=hub||topLayer()
    const focused=hub||(!layer && (e.target.closest?.('#primary-menu')||readerPanel()||document.querySelector('.ng-home,.ng-catalog,.ng-study')||
      e.target.closest?.('.stream-hub,.im-library')))
    let action=''
    if(menuKey || (!e.ctrlKey && e.key.toLowerCase()==='n' && focused))action='menu'
    else if(hub && e.key==='Escape')action='back'
    else if(focused && !e.ctrlKey && e.key==='Enter' && e.target.matches?.('.ng-poster'))action='ok'
    else if(focused && !e.ctrlKey && e.key.startsWith('Arrow')){
      if(e.target.matches?.('.hub-tile') || (e.key==='ArrowDown' && e.target.closest?.('.hub-focus')))return
      action=e.key.slice(5)
    }
    else if(e.repeat && (e.key==='Enter'||e.key===' ') && (focused||document.querySelector('[data-ng-default]')))action='ignore'
    if(!action)return
    e.preventDefault()
    e.stopImmediatePropagation()
    if(action!=='ignore' && (!e.repeat||action.length<=5 && e.key.startsWith('Arrow')))command(action)
  }
  // Require a neutral input after reconnecting or returning to this window.
  // The button used to wake a controller must never rate a card.
  let frame=0,previous='',next=0,armed=false
  function poll(now) {
    frame=0
    if(!document.hasFocus()||document.hidden){armed=false;return}
    let pad
    try { pad=Array.from(navigator.getGamepads?.()||[]).find(p=>p?.connected) } catch { return }
    if(!pad){armed=false;return}
    const key=padCommand(pad)
    if(!armed){
      armed=!key
      frame=requestAnimationFrame(poll)
      return
    }
    const direction=['Up','Down','Left','Right'].includes(key)
    if(key && (key!==previous || (direction && now>=next))){
      command(key)
      next=now+(key===previous?140:360)
    }
    previous=key
    frame=requestAnimationFrame(poll)
  }
  function start(){
    if(!frame)frame=requestAnimationFrame(poll)
  }
  function stop(){
    cancelAnimationFrame(frame)
    frame=0
    previous=''
    armed=false
  }
  function reconnect(){ stop();start() }
  window.addEventListener('keydown',keydown,true)
  window.addEventListener('gamepadconnected',start)
  window.addEventListener('gamepaddisconnected',reconnect)
  window.addEventListener('focus',start)
  window.addEventListener('blur',stop)
  start()
  return ()=>{
    stop()
    window.removeEventListener('keydown',keydown,true)
    window.removeEventListener('gamepadconnected',start)
    window.removeEventListener('gamepaddisconnected',reconnect)
    window.removeEventListener('focus',start)
    window.removeEventListener('blur',stop)
  }
}
