// Count completed tasks rather than rounded percentages (199 / 200 can display 100%).
export function didComplete(before,after){return !!before&&!!after&&before.done<before.total&&after.total>0&&after.done===after.total;}

export function makeConfettiFlight({x,y,width,height,random=Math.random}){
  const duration=3200+random()*1700,delay=random()*750;
  const distance=height-y+60+random()*50,spread=random()*width-x;
  const phase=random()*Math.PI*2,flutter=7+random()*15,frequency=3+random()*4;
  const initialFall=.15+random()*.18,spin=(random()<.5?-1:1)*(300+random()*700);
  const points=Array.from({length:41},(_,i)=>{const t=i/40,seconds=t*duration/1000;return {t,x:spread*(1-Math.exp(-3.8*t))+Math.sin(seconds*frequency+phase)*flutter*(1-Math.exp(-6*t)),y:distance*(initialFall*t+(1-initialFall)*t*t),rotation:spin*t};});
  return {duration,delay,points};
}

let stopActive=null;
export function celebrateFromBar(bar){
  stopActive?.();
  if(!bar||document.visibilityState==='hidden'||window.matchMedia('(prefers-reduced-motion: reduce)').matches||typeof Element.prototype.animate!=='function')return false;
  const rect=bar.getBoundingClientRect();
  if(rect.width<=0)return false;
  const x=Math.max(10,Math.min(window.innerWidth-10,rect.left+rect.width/2));
  // When the header is above the viewport, keep the burst at its nearest visible edge.
  const y=Math.max(10,Math.min(window.innerHeight-10,rect.top+rect.height/2));
  const layer=document.createElement('div');layer.className='confetti-layer';layer.setAttribute('aria-hidden','true');
  const accent=getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()||'#47755b';
  const colors=[accent,'#78a2d5','#dda0aa','#e2c76a','#9bbba1','#c6bddc'];
  const animations=[];let cleanupTimer;
  const stop=()=>{clearTimeout(cleanupTimer);animations.forEach(a=>a.cancel());layer.remove();document.removeEventListener('visibilitychange',onVisibility);if(stopActive===stop)stopActive=null;};
  const onVisibility=()=>{if(document.visibilityState==='hidden')stop();};
  stopActive=stop;document.body.append(layer);
  let lastFinish=0;
  for(let i=0;i<180;i++){
    const piece=document.createElement('i');piece.className='confetti-piece';
    const width=5+Math.random()*4,height=7+Math.random()*6;
    Object.assign(piece.style,{left:x+'px',top:y+'px',width:width+'px',height:height+'px',background:colors[i%colors.length],borderRadius:i%7===0?'50%':'1px'});
    layer.append(piece);
    const flight=makeConfettiFlight({x,y,width:window.innerWidth,height:window.innerHeight});
    const keyframes=flight.points.map(p=>({offset:p.t,transform:`translate3d(${p.x}px,${p.y}px,0) rotate(${p.rotation}deg) rotateY(${p.rotation*1.4}deg)`,opacity:p.t===0?0:1}));
    const animation=piece.animate(keyframes,{duration:flight.duration,delay:flight.delay,easing:'linear',fill:'both'});
    animation.onfinish=()=>piece.remove();animations.push(animation);
    lastFinish=Math.max(lastFinish,flight.duration+flight.delay);
  }
  document.addEventListener('visibilitychange',onVisibility);cleanupTimer=setTimeout(stop,lastFinish+150);return true;
}
