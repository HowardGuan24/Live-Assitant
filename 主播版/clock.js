const samples=[]
function tick(){
 const now=new Date(Date.now()+28800000)
 document.querySelector('output').textContent=now.toISOString().slice(11,21)
}
tick();setInterval(tick,50)
function parse(v){
 if(!/^([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d)?$/.test(v))return NaN
 return v.split(':').reduce((a,b)=>a*60+Number(b),0)
}
document.querySelector('button').onclick=()=>{
 let [a,b]=[...document.querySelectorAll('input')].map(i=>parse(i.value.trim()))
 let delta=Math.round(((a-b+86400)%86400)*10)/10
 if(!(delta>=0&&delta<=300)){document.querySelector('#msg').textContent='请核对格式、先后顺序和时差（最多 300 秒）。';return}
 samples.push(delta)
 let sorted=[...samples].sort((a,b)=>a-b),n=sorted.length
 document.querySelector('#msg').textContent='测量记录（秒）　'+samples.join(' / ')
 document.querySelector('#result').textContent='中位数 '+((sorted[Math.floor(n/2)]+sorted[Math.floor((n-1)/2)])/2).toFixed(1)+' 秒 · 范围 '+sorted[0]+' 至 '+sorted.at(-1)+' 秒'
 document.querySelectorAll('input').forEach(i=>i.value='')
}
