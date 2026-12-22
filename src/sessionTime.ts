// Empty means an untimed manual entry. Zero is a measured duration.
export function sessionDuration(minutes:string, seconds:string) {
  if(minutes===''&&seconds==='')return null
  if(!/^\d*$/.test(minutes)||!/^\d*$/.test(seconds)||+seconds>59)return
  const total=Number(minutes)*60+Number(seconds)
  return total<=86400?total:undefined
}
export function localDate(stamp:number){
  const d=new Date(stamp)
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
}
export function sessionStamp(original:number, date:string) {
  if(!/^\d{4}-\d\d-\d\d$/.test(date))return
  if(date===localDate(original))return original
  const [year,month,day]=date.split('-').map(Number)
  const d=new Date(original)
  const stamp=d.setFullYear(year,month-1,day)
  if(stamp>=0&&localDate(stamp)===date)return stamp
}
