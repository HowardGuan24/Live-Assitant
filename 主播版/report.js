function renderReport(d){
  busy=false
  show('report')
  const host=$('report'), ai=d.result
  host.axisObserver?.disconnect()
  const source=d.signals.find(s=>s.flow), rows=source?.flow||[], aligned=source?.aligned
  const average=source?.averageOnline===true
  const onlineValue=r=>average?r.avgOn:r.on
  const onlineTitle=average?'平均在线':'在线'
  const chatOnly=!!source?.chatOnly
  const hasChat=!!source?.aligned?.events?.length
  const sampled=chatOnly&&rows.some(r=>Number.isFinite(r.on))
  let viewingOnline=sampled
  const audienceLabel=r=>Number.isFinite(r.on)?'在线 '+num(r.on)+' 人':'在线 —'
  const windows=document.documentElement.dataset.windows==='1'
  const isBili=d.platform==='bili'||(!d.platform&&!windows&&chatOnly)
  const canImport=windows&&!isBili&&d.file&&!d.practice&&d.state==='ready'
  const start=aligned?.start??0
  const time=t=>aligned&&!chatOnly&&!source.relative&&!source.simulated?new Date(Math.round(t+start)*1000).toISOString().slice(11,19):tm(t)
  const events=[...d.lines.map(l=>({...l,chat:false})),...(aligned?.events||[]).map(e=>({t:e.t,text:e.msg,chat:true}))].sort((a,b)=>a.t-b.t)
  const audio=d.mode==='mic'||/\.(mp3|m4a|wav|aac|flac|ogg)$/i.test(d.file)
  const live=['mic','window','tab'].includes(d.mode)
  const stamp=d.liveStartedAt>0?d.liveStartedAt:live&&d.recordedAt>0?d.recordedAt:null
  const cn=t=>new Date((t+28800)*1000).toISOString().slice(0,19).replace('T',' ')
  function range(seconds){
    if(!stamp)return ''
    const end=d.liveEndedAt>stamp?d.liveEndedAt:Number.isFinite(seconds)&&seconds>0?stamp+Math.round(seconds):null
    if(!end)return ''
    const a=cn(stamp),b=cn(end)
    const digits=a.endsWith(':00')&&b.endsWith(':00')?16:19
    return a.slice(0,digits)+' – '+b.slice(a.slice(0,10)===b.slice(0,10)?11:0,digits)+' 北京时间'
  }
  const duration=aligned?aligned.end-start:undefined
  const canSync=d.platform!=='wx'&&!windows&&!isBili&&live && d.state==='ready' && !source
  const mediaTag=audio?'audio':'video'
  const clips=(ai?.points||[]).map(p=>({p,l:d.lines.find(l=>l.id===p.id)})).filter(x=>x.l)
  const moments=ai?.moments||[]
  function advice(note){
    const demo=note.demo_after
    const link=Number.isFinite(demo)?'<button class="demoLink" data-clip="'+demo+'">听示范 '+tm(demo)+' ↗</button>':''
    const quote=note.chat_quote
    const chat=Number.isFinite(quote?.t)?'<button class="chatQuote" data-clip="'+quote.t+'">弹幕 '+tm(quote.t)+'　'+esc(quote.msg)+'</button>':''
    const action=note.action?.trim()?'<p><b>建议　</b>'+esc(note.action)+'</p>':''
    const label='action' in note?'可以这样说':link?'示范后补一句':'下次说'
    const example=note.rewrite?.trim()?'<div class="alternative"><b>'+label+'</b>'+esc(note.rewrite)+'</div>':''
    return chat+'<p>'+esc(note.observation)+link+'</p>'+action+example
  }
  function card(m){
    const line=d.lines.find(l=>l.id===m.id)
    if(!line)return ''
    const stats=[m.enter!=null?'进入 '+m.enter:null,m.leave!=null?(m.estimated?'估算离开 ':'离开 ')+m.leave:null,m.comments?m.comments+' '+m.unit:null].filter(Boolean).join('　')
    const tone=['流失高峰','进出异常'].includes(m.kind)?'loss':'gain'
    return '<article class="moment '+tone+'"><div class="momentHead"><b>'+esc(m.kind)+'</b><small>'+tm(m.t)+' – '+tm(m.end)+'</small><button data-clip="'+line.t+'">回看原话 ↗</button></div><div class="evidence">'+esc(stats)+'</div><q>'+esc(line.text)+'</q>'+advice(m)+'</article>'
  }
  const featured=moments.length?'<div class="momentList recommendations">'+moments.map(card).join('')+'</div>':''
  host.innerHTML=`
    <div class="between rTitle"><div class="recordTitle"><h1>${d.file?'直播回放':'直播复盘'}</h1><span id="length">${range(duration)}</span></div>
    <div class="row">${canSync?'<button id="resync">同步抖音</button>':''}
    ${d.state==='failed'?'<button id="tryASR">重新转写</button>':!ai&&(d.lines.length||rows.length)?'<button id="tryAI">生成复盘</button>':''}
    ${canImport?'<button id="importFlow">导入流量表</button><input id="csvFlow" type="file" accept=".csv" hidden>':''}
    <button id="another">新场次</button></div></div>
    <div class="rGrid ${d.file?'':'noMedia'}">
    <div>${d.file?'<'+mediaTag+' controls playsinline preload="metadata" id="replay"></'+mediaTag+'>':''}
    <section class="rFlow" ${isBili&&!rows.length?'hidden':''}><div class="between">${sampled&&!hasChat?'<h2>在线人数</h2>':sampled?'<div class="curveModes"><button id="showOnline" aria-pressed="true">在线人数</button><button id="showMessages" aria-pressed="false">弹幕趋势</button></div>':chatOnly?'<h2>弹幕趋势</h2>':'<h2>观众进出</h2>'}<small id="currentMinute"></small><div id="values"></div></div><div id="plot"><div id="trend"></div></div><div id="totals"></div></section>
    ${d.chatNotice?'<p class="closing">'+esc(d.chatNotice)+'</p>':''}
    </div>
    <section class="rText"><div id="filters"><button data-kind="all">全部</button><button data-kind="talk">发言</button><button data-kind="chat">弹幕</button></div><div id="feed"></div></section>
    </div>
    <div class="between" id="momentBar" ${featured?'':'hidden'}><h2 class="heading">关键片段</h2><button id="addPick" hidden>＋ 添加片段</button></div>
    ${featured||(!clips.length&&ai?'<p class="closing">'+esc(ai.verdict)+'</p>':'')}
    <p id="pickStatus" role="status"></p><div class="momentList" id="pickedList" hidden></div>
    <dialog id="pickDialog" aria-labelledby="pickTitle">
      <h2 id="pickTitle">添加复盘片段</h2>
      <div class="pickTools"><input type="search" id="pickSearch" placeholder="搜索发言或时间" aria-label="搜索发言或时间"><select aria-label="片段排序" id="pickSort"><option value="t">按时间</option>${isBili?'':'<option value="enter">进入最多</option><option value="leave">离开最多</option>'}${isBili&&!hasChat?'':'<option value="comments">弹幕最多</option>'}</select></div>
      <div id="pickOptions"></div><div id="pickError" role="alert"></div>
      <footer><span id="pickCount"></span><button id="pickCancel">取消</button><button id="pickSave">添加</button></footer>
    </dialog>
    ${clips.length?'<section class="rAdvice"><h2>发言建议</h2>'+clips.map(({p,l},i)=>(i===3?'<details><summary>更多建议</summary>':'')+'<div><button data-seek="'+l.t+'">'+time(l.t)+'</button> '+esc(p.observation)+'<p>'+esc(p.rewrite)+'</p></div>').join('')+(clips.length>3?'</details>':'')+'</section>':''}
    ${ai?.next_test?'<p class="closing">下场试试　'+esc(ai.next_test)+'</p>':''}
    ${!events.length&&d.signals.length&&!rows.length?'<p>'+esc(d.signals.map(s=>s.text).join(' '))+'</p>':''}`
  history.replaceState(null,'','/?'+new URLSearchParams({...isBili?{platform:'bili'}:d.platform==='wx'?{platform:'wx'}:douyin?{platform:'douyin'}:{},session:d.id}))
  const player=$('replay')
  players=player?[player]:[]
  if(player){
    player.ondurationchange=()=>{if(player===$('replay')&&Number.isFinite(player.duration))$('length').textContent=range(player.duration)}
    player.src='/play/'+d.id
    player.onloadedmetadata=player.ondurationchange
  }
  $('another').onclick=()=>{player?.pause();location.assign('/')}
  if(canImport){
    $('importFlow').onclick=()=>$('csvFlow').click()
    $('csvFlow').onchange=async event=>{
      const file=event.target.files[0]
      event.target.value=''
      if(!file)return
      try{
        if(file.size>2000000)throw Error('请使用小于 2 MB 的流量表。')
        const {rows,step}=metrics(csv(await file.text()))
        if(!confirm('将按录制起点对齐 '+rows.length+' 段流量，每段 '+step+' 秒。保留原片和弹幕，替换流量、复盘建议和自选片段。继续吗？'))return
        player?.pause()
        $('importFlow').disabled=true
        await follow(await api('flow-import',{id:d.id,rows}))
      }catch(err){
        warn(err.message)
        if($('importFlow'))$('importFlow').disabled=false
      }
    }
  }
  function action(id,op){
    if(!$(id))return
    $(id).onclick=async()=>{
      try{player?.pause();$(id).disabled=true;await follow(await api(op,{id:d.id,auto:true,douyin}))}
      catch(e){warn(e.message);if($(id))$(id).disabled=false}
    }
  }
  action('resync','sync');action('tryAI','analyze');action('tryASR','finish')
  if($('tryAI') && typeof manualMode==='function'){
    $('tryAI').textContent=manualMode()?'复制给 AI':'生成复盘'
    const direct=$('tryAI').onclick
    $('tryAI').onclick=()=>manualMode()?exchangeReview(d.id).catch(e=>warn(e.message)):direct()
  }
  if(d.error)warn(d.error)
  const feed=$('feed')
  feed.innerHTML=events.map((e,i)=>'<button class="event '+(e.chat?'chat':'talk')+'" data-seek="'+e.t+'"><time>'+time(e.t)+'</time><span>'+(e.chat?'<b>弹幕</b> ':'')+esc(e.text)+'</span></button>').join('')+'<p id="empty"></p>'
  Array.from($('filters').children).forEach((b,i)=>b.textContent+='  '+[events.length,d.lines.length,events.length-d.lines.length][i])
  const items=[...feed.querySelectorAll('button')]
  const offset=r=>r.sec!=null?r.sec-start:r.label?(aligned?clock(r.label)-start:null):r.t

  const step=source?.step||(rows.some((r,i)=>i&&offset(r)-offset(rows[i-1])===30)?30:60)
  const changes=rows.map((r,i)=>{
    const n=rows[i+1],gap=n?offset(n)-offset(r):0
    const loss=aligned&&gap===step&&[r.a,r.on,n.on].every(Number.isFinite)?r.a+r.on-n.on:null
    return {t:offset(r),end:offset(r)+step,loss:loss!==null&&loss>=0?loss:null}
  })
  let selected=-1,active=-1,hover=-1
  const chart=$('trend')
  function drawCurve(){
    host.axisObserver?.disconnect()
    $('plot').querySelectorAll('svg,.scale,.ticks').forEach(el=>el.remove())
    if(rows.length){
    const points=rows.map((r,i)=>chatOnly?[viewingOnline?r.on:r.messages]:[r.a,onlineValue(r),r.b??changes[i].loss])
    const max=Math.max(1,...points.flat().filter(Number.isFinite))
    const label=i=>rows[i].label||tm(rows[i].t??changes[i].t??0)
    const full=!source.snapshot&&changes.every((c,i)=>c.t!=null&&(!i||c.t===changes[i-1].end))&&(!aligned||(changes[0].t===0&&Math.abs(changes.at(-1).end-duration)<=1))
    if(viewingOnline)$('totals').textContent='每 '+step+' 秒采样　有效读数 '+rows.filter(r=>Number.isFinite(r.on)).length+' / '+rows.length
    else if(chatOnly)$('totals').textContent='每 '+step+' 秒一段　识别到 '+aligned.events.length+' 条弹幕'
    else if(full)$('totals').textContent=['进入','离开'].map((name,k)=>rows.every(r=>Number.isFinite(r[k?'b':'a']))?'累计'+name+' '+num(sum(rows,k?'b':'a'))+' 人次':'').filter(Boolean).join('　')
    const slots=changes.map((c,i)=>c.t??i*step)
    const span=slots.at(-1)-slots[0]
    const x=i=>span>0?100*(slots[i]-slots[0])/span:50
    const unit=10**Math.max(0,Math.floor(Math.log10(max))-1)
    const ceiling=Math.ceil(max/(unit*2))*unit*2
    const y=v=>94-88*v/ceiling
    for(const v of [0,ceiling/2,ceiling]){
      const mark=document.createElement('span')
      mark.className='scale'
      mark.style.top=y(v)+'%'
      mark.textContent=v>=10000?+(v/10000).toFixed(2)+'万':v
      $('plot').append(mark)
    }
    const lines=Array.from({length:chatOnly?1:3},(_,k)=>{
      let path='',prev=-2
      points.forEach((v,i)=>{
        if(!Number.isFinite(v[k]))return
        path+=(prev===i-1&&slots[i]-slots[prev]===step?'L':'M')+x(i)+' '+y(v[k])
        prev=i
      })
      return '<path class="s'+k+'" d="'+path+'" vector-effect="non-scaling-stroke"/>'
    }).join('')
    chart.insertAdjacentHTML('beforebegin','<svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">'+lines+'</svg>')
    chart.innerHTML=rows.map((r,i)=>{
      const c=changes[i],available=player&&c.t!=null&&c.end>0&&(!aligned||c.t<duration)
      const l=i?(x(i-1)+x(i))/2:0,rgt=i+1<rows.length?(x(i)+x(i+1))/2:100
      const pos=(x(i)-l)*100/(rgt-l||1)
      const tip=esc(viewingOnline?tm(r.sampleAt??r.t)+'　'+audienceLabel(r):chatOnly?label(i)+'　弹幕 '+r.messages+' 条':label(i)+'　进入 '+(r.a??'—')+'　'+onlineTitle+' '+(onlineValue(r)??'—')+(r.b==null?'　估算离开 ':'　离开 ')+(points[i][2]??'—'))
      return '<button title="'+tip+'" aria-label="'+tip+'" data-row="'+i+'" class="'+(available?'':'off')+'" style="left:'+l+'%;width:'+(rgt-l)+'%;--pos:'+pos+'%">'+points[i].map((v,k)=>Number.isFinite(v)?'<i class="s'+k+'" style="top:'+y(v)+'%"></i>':'').join('')+'</button>'
    }).join('')
    chart.classList.toggle('dense',rows.length>40)
    const ticks=document.createElement('div')
    ticks.className='ticks'
    $('plot').append(ticks)
    function axis(){
      const gap=slots.length>1?Math.min(100,100*(label(0).length>5?75:54)/Math.max(1,chart.clientWidth)):0
      let last=-101
      ticks.innerHTML=rows.map((r,i)=>{
        const at=x(i)
        if(i&&i<rows.length-1&&(at-last<gap||100-at<gap))return ''
        last=at
        return '<span style="left:'+at+'%">'+esc(label(i))+'</span>'
      }).join('')
    }
    axis()
    host.axisObserver=new ResizeObserver(axis)
    host.axisObserver.observe(chart)
  }else chart.textContent=d.syncMissed?'未同步，打开直播伴侣复盘页后重试。':'暂无流量数据'
  }
  drawCurve()
  function switchMetric(online){
    viewingOnline=online
    $('showOnline').setAttribute('aria-pressed',String(online))
    $('showMessages').setAttribute('aria-pressed',String(!online))
    const i=selected
    selected=-2
    drawCurve()
    minute(i)
  }
  if(sampled&&hasChat){
    $('showOnline').onclick=()=>switchMetric(true)
    $('showMessages').onclick=()=>switchMetric(false)
  }
  function minute(i){
    if(selected===i)return
    selected=i
    const r=rows[i]
    for(let [k,b] of [...chart.children].entries())b.classList.toggle('at',k===i)
    $('currentMinute').textContent=r?(viewingOnline?tm(r.sampleAt??r.t):r.label||tm(r.t??changes[i].t??0)):''
    $('values').innerHTML=viewingOnline?(r?'<span>'+audienceLabel(r)+'</span>':''):chatOnly?(r?'<span>弹幕 '+r.messages+' 条</span>':''):r?'<span>进入 '+(r.a??'—')+'</span><span>'+onlineTitle+' '+(onlineValue(r)??'—')+'</span><span>'+(r.b!=null?'离开 '+r.b:changes[i].loss!=null?'估算离开 '+changes[i].loss:'离开 —')+'</span>'+(chart.children[i].classList.contains('off')&&player?'　无对应录像':''):''
  }
  function track(t,scroll=true){
    let i=events.findLastIndex((e,k)=>e.t<=t&&!items[k].hidden)
    if(active!==i){
      items[active]?.classList.remove('now')
      active=i
      const el=items[i]
      if(el){
        el.classList.add('now')
        if(scroll)feed.scrollTop=el.offsetTop-feed.clientHeight/3
      }
    }
    if(rows.length&&hover<0)minute(changes.findIndex(x=>x.t!==null&&x.t<=t&&t<x.end))
  }
  $('filters').onclick=e=>{
    const k=e.target.dataset.kind
    if(!k)return
    for(let b of $('filters').children)b.classList.toggle('selected',b.dataset.kind===k)
    items.forEach(el=>el.hidden=k!=='all'&&!el.classList.contains(k))
    $('empty').textContent=items.some(el=>!el.hidden)?'':k==='chat'?'未识别到弹幕':'暂无内容'
    track(player?.currentTime||0)
  }
  $('filters').firstElementChild.click()
  if(rows.length&&selected<0)minute(0)
  if(player)player.ontimeupdate=()=>track(player.currentTime)
  function seek(t){
    if(!player)return track(t)
    player.currentTime=t
    player.play().catch(()=>{})
    track(t)
  }
  // Manual picks stay independent from the ranked highlights.
  const online=typeof api==='function'
  const storageKey='ying-picks-'+d.id
  let picked=d.picked||{}
  if(!online)try{picked=JSON.parse(localStorage.getItem(storageKey)||'{}')}catch{}
  const auto=new Set(moments.map(m=>m.t))
  const sections=new Map()
  const size=changes.length?step:30
  for(const w of d.lines){
    const block=changes.length?changes.findIndex(x=>x.t!=null&&x.t<=w.t&&w.t<x.end):Math.floor(w.t/size)
    if(block<0)continue
    const t=changes.length?Math.max(0,changes[block].t):block*size
    if(auto.has(t))continue
    const end=Math.min(changes[block]?.end??t+size,duration??Infinity)
    if(!(end>t&&w.t<end))continue
    if(!sections.has(t)){
      const r=rows[block],loss=changes[block]?.loss
      sections.set(t,{t,end,online:sampled?r?.on:null,enter:r?.a,leave:r?.b??loss,estimated:r?.b==null&&loss!=null,
        comments:isBili&&!hasChat?null:aligned?.events?.filter(e=>t<=e.t&&e.t<end&&!e.uncertain).length,words:[]})
    }
    sections.get(t).words.push(w)
  }
  if(sections.size&&d.state==='ready'){
    const picker=$('pickDialog'),list=$('pickOptions'),save=$('pickSave'),panel=$('pickedList')
    const pending=new Set()
    let draft,initial
    $('addPick').hidden=false
    $('momentBar').hidden=false
    function stats(x){
      return [x.online!=null?audienceLabel({on:x.online}):'',x.enter!=null?'进入 '+x.enter:'',x.leave!=null?(x.estimated?'估算离开 ':'离开 ')+x.leave:'',x.comments!=null?'弹幕 '+x.comments:''].filter(Boolean).join('　')
    }
    function draw(){
      const chosen=[...sections.values()].filter(x=>picked[x.t])
      panel.hidden=!chosen.length
      panel.innerHTML=chosen.map(x=>{
        const note=picked[x.t].note
        const w=x.words.find(l=>l.id===note?.id)||x.words[0]
        const detail=note?advice(note):pending.has(x.t)?'<p>正在分析发言…</p>':online?'<button class="pickRetry" data-retry="'+x.t+'">重新分析</button>':''
        return '<article class="moment"><div class="momentHead"><b>自选</b><small>'+tm(x.t)+' – '+tm(x.end)+'</small><button data-clip="'+w.t+'">回看原话 ↗</button><button data-drop="'+x.t+'" aria-label="移除 '+tm(x.t)+'">移除</button></div><div class="evidence">'+stats(x)+'</div><q>'+esc(w.text)+'</q>'+detail+'</article>'
      }).join('')
    }
    async function storePicks(add,remove){
      const pairs=add.map(t=>[t,sections.get(t).end])
      if(online)picked=await api('pick',{id:d.id,add:pairs,remove})
      else{
        const next={...picked}
        for(const [t,end] of pairs)next[t]={t,end}
        for(const t of remove)delete next[t]
        localStorage.setItem(storageKey,JSON.stringify(next))
        picked=next
      }
      d.picked=picked
    }
    async function analyze(starts){
      if(!online||!starts.length)return
      if(manualMode()){
        if(starts.length>6){$('pickStatus').textContent='复制给 AI 时每次最多分析 6 段。';return}
        try{await exchangeReview(d.id,starts)}catch(e){$('pickStatus').textContent=e.message}
        return
      }
      starts.forEach(t=>pending.add(t))
      draw()
      for(let i=0;i<starts.length;i+=6){
        const batch=starts.slice(i,i+6).filter(t=>picked[t])
        if(!batch.length)continue
        try{
          const notes=await api('picked_notes',{id:d.id,starts:batch})
          for(const [t,n] of Object.entries(notes))if(picked[t])picked[t].note=n
        }catch(e){$('pickStatus').textContent='片段已保存。'+e.message}
        finally{batch.forEach(t=>pending.delete(t));draw()}
      }
    }
    function count(){
      const added=[...draft].filter(t=>!initial.has(t)).length
      const removed=[...initial].filter(t=>!draft.has(t)).length
      $('pickCount').textContent='已选 '+draft.size+' 段'
      save.disabled=!added&&!removed
      save.textContent=removed?'保存更改':added?'添加 '+added+' 段':'添加'
    }
    function populate(){
      const sort=$('pickSort').value,key=$('pickSearch').value.trim()
      const now=player?.currentTime??0
      const all=[...sections.values()].filter(x=>!key||tm(x.t).includes(key)||x.words.some(w=>w.text.includes(key)))
      if(sort!=='t')all.sort((a,b)=>(b[sort]??-1)-(a[sort]??-1)||a.t-b.t)
      list.innerHTML=all.map(x=>{
        const current=player&&x.t<=now&&now<x.end
        const word=x.words.find(w=>key&&w.text.includes(key))||x.words[0]
        return '<label '+(current?'class="currentPick"':'')+'><input type="checkbox" value="'+x.t+'" '+(draft.has(x.t)?'checked':'')+'><span><span class="pickMeta"><b>'+tm(x.t)+' – '+tm(x.end)+'</b>'+(current?'<em>当前播放</em>':'')+'<small>'+stats(x)+'</small></span><span class="pickWords">'+esc(word.text)+'</span></span></label>'
      }).join('')||'<p>没有匹配的片段</p>'
      list.scrollTop=0
      count()
    }
    $('addPick').onclick=()=>{
      player?.pause()
      initial=new Set([...sections.keys()].filter(t=>picked[t]))
      draft=new Set(initial)
      $('pickSearch').value=''
      $('pickSort').value='t'
      $('pickError').textContent=''
      populate()
      picker.showModal()
      list.querySelector('.currentPick')?.scrollIntoView({block:'nearest'})
    }
    $('pickSort').onchange=populate
    $('pickSearch').oninput=populate
    $('pickCancel').onclick=()=>picker.close()
    list.onchange=e=>{
      const t=+e.target.value
      if(e.target.checked)draft.add(t);else draft.delete(t)
      count()
    }
    save.onclick=async()=>{
      const add=[...draft].filter(t=>!initial.has(t))
      const remove=[...initial].filter(t=>!draft.has(t))
      save.disabled=true
      try{
        await storePicks(add,remove)
        picker.close()
        $('pickStatus').textContent=''
        draw()
        analyze(add)
        if(add.length)panel.scrollIntoView({block:'nearest'})
      }catch(e){$('pickError').textContent=e.message;count()}
    }
    panel.onclick=async e=>{
      const btn=e.target.closest('button')
      if(!btn)return
      if(btn.hasAttribute('data-drop')){
        try{await storePicks([],[+btn.dataset.drop]);draw()}catch(err){$('pickStatus').textContent=err.message}
      }else if(btn.hasAttribute('data-retry'))analyze([+btn.dataset.retry])
    }
    draw()
  }
  host.onclick=e=>{
    const el=e.target.closest('[data-clip]')
    if(!el)return
    $('filters').firstElementChild.click()
    seek(+el.dataset.clip)
    if(player)player.scrollIntoView({block:'nearest',behavior:'smooth'})
  }
  host.querySelectorAll('[data-seek]').forEach(el=>el.onclick=()=>seek(+el.dataset.seek))
  chart.onpointermove=e=>{
    const row=e.target.closest('button[data-row]')
    if(row&&e.pointerType==='mouse'){hover=+row.dataset.row;minute(hover)}
  }
  chart.onpointerleave=()=>{
    if(hover<0)return
    hover=-1
    if(player)track(player.currentTime,false)
  }
  chart.onclick=e=>{
    const b=e.target.closest('button[data-row]')
    if(!b)return
    const i=+b.dataset.row
    hover=-1
    if(!b.classList.contains('off'))seek(Math.max(0,viewingOnline?rows[i].sampleAt??changes[i].t:changes[i].t))
    else {player?.pause();minute(i)}
  }
  window.scrollTo(0,0)
}
