const winHost=document.documentElement.dataset.windows==='1';
let pendingDraft=null;
let mode = "tab",
  current,
  recorder,
  stream,
  ctx,
  wave,
  clockID,
  zero,
  writing = Promise.resolve(),
  uploadError,
  sessionTimer,
  busy = false,
  auth,
  signals = [],
  unlock = null,
  players = [];
function show(id) {
  const home=id==="setup" && !platform;
  $("platformSelect").hidden=!home;
  $("past").hidden=home;
  if(home)id="platformSelect";
  for (let k of ["setup", "record", "busy", "review","report"]) $(k).hidden = k !== id;
  document.body.classList.toggle("reporting",id==="report")
  if(id!=="report")$("report").replaceChildren()
}
function warn(s = "") {
  $("warn").textContent = s;
  $("warn").hidden = !s;
  if (s) $("warn").scrollIntoView({ block: "nearest" });
}
async function api(op, o = {}, raw = false) {
  let r;
  try {
    r = await fetch("/" + op, {
      method: "POST",
      headers: {
        "X-YC": "studio",
        "Content-Type": raw ? "application/octet-stream" : "application/json",
      },
      body: raw ? o : JSON.stringify(o),
    });
  } catch {
    throw Error("映场本机服务没有响应，请双击「打开映场.command」后重试。");
  }
  let d = await r.json();
  if (!r.ok) throw Error(d.error || "本机服务请求失败");
  return d;
}
function waiting(title, s) {
  busy = true;
  show("busy");
  $("doing").textContent = title;
  $("info").textContent = s;
}
function box(t, html) {
  $("bt").textContent = t;
  $("bd").innerHTML = html;
  $("box").showModal();
}
$("close").onclick = () => $("box").close();
const modes = {
  tab: [
    "选直播标签页",
    "在 Chrome 打开有画面和声音的观众页，戴上耳机。",
    "点下方按钮，选直播间标签页，勾选「共享标签页音频」。",
    "确认预览中能看到直播，音量条在动。下播时点「结束并生成报告」。",
  ],
  window: [
    "选择直播窗口",
    "打开抖音直播伴侣或微信直播主窗口，保留右侧互动消息。",
    "点下方按钮，选「窗口」里的直播窗口，允许使用麦克风。",
    "录的是你在电脑前说的话。戴上耳机，避免扬声器回声。",
  ],
  mic: [
    "开始录音",
    "在电脑前正常开播，不必打开第二个直播页面。",
    "点下方按钮，允许使用麦克风，先说一句话确认音量条在动。",
    "结束后自动转写。这个模式只录你的声音，不录画面和弹幕。",
  ],
};
function choose(k) {
  mode = k;
  document
    .querySelectorAll("[data-mode]")
    .forEach((b) => b.classList.toggle("chosen", b.dataset.mode === mode));
  $("instructions").innerHTML = modes[k]
    .slice(1)
    .map((x, i) => "<div><b>" + (i + 1) + "</b>" + x + "</div>")
    .join("");
  $("go").textContent = modes[k][0];
}
document
  .querySelectorAll("[data-mode]")
  .forEach((b) => (b.onclick = () => choose(b.dataset.mode)));
const selectedPlatform=new URLSearchParams(location.search).get('platform')
const douyin=selectedPlatform==='douyin', bili=selectedPlatform==='bili'
const platform=bili?'bili':douyin?'douyin':selectedPlatform==='wx'?'wx':''
if(platform==='wx'){
 document.querySelector('[data-mode="window"] b').textContent='视频号直播窗口'
 modes.window[0]='选择视频号窗口'
 modes.window[1]='在微信中打开视频号直播，确认能看到评论。'
 $('liveTip').textContent='下播后点击「结束并生成报告」。'
}
if(bili){
 document.querySelector('#setup h1').textContent='录下 B 站直播姬'
 document.querySelector('#setup p').textContent='录制主播发言和弹幕，下播后回看观众提问和主播回应。'
 document.querySelector('[data-mode="window"] b').textContent='B 站直播姬'
 modes.window=['选择直播姬窗口','让右侧互动区保持可见，尽量隐藏粉丝勋章。','选择直播姬主窗口，允许使用麦克风。','下播后点「结束并生成报告」。']
 $('liveTip').textContent='保留右侧弹幕，下播后点击结束即可。'
 $('textBtn').parentElement.querySelector('span').hidden=true
 $('textBtn').hidden=true
 document.querySelector('#setup aside').hidden=true
 document.querySelector('#setup .grid').style.gridTemplateColumns='minmax(0,760px)'
}
if(douyin){
 document.querySelector('#setup h1').textContent='录下抖音直播伴侣';
 document.querySelector('#setup p').textContent='先选窗口并开始录制，再到抖音直播伴侣开播。';
 document.querySelector('[data-mode="window"] b').textContent='抖音直播伴侣';
 modes.window=['选择抖音直播伴侣窗口','保留主窗口里的画面、顶部观看数和右侧「互动消息」。','点下方按钮，在「窗口」中选「抖音直播伴侣」，允许麦克风。','确认能看到预览、音量条会动。下播后保留复盘页，点「结束并生成报告」。'];
}
if(winHost&&douyin){
 modes.window[3]='确认预览和音量后开播。下播后点「结束并生成报告」，可在报告里导入流量表。';
}
choose('window');
show("setup");
function manualMode(){return !auth || auth.provider==='manual'}
async function status() {
  auth = await api("status");
  const provider=auth.providers.find(x=>x.key===auth.provider)
  $("account").textContent = provider.label;
  $("account").classList.toggle("ok",provider.available && !manualMode())
  $("account").title = provider.available ? "切换复盘助手" : "未检测到该助手，点击切换"
  $("account").setAttribute("aria-label",provider.label+"，"+$("account").title)
  $("chartBox").hidden=auth.provider!=='codex'
  $("send").textContent=manualMode()?'复制给 AI':'生成复盘'
  if($('tryAI'))$('tryAI').textContent=manualMode()?'复制给 AI':'生成复盘'
  if (!auth.asr)warn("缺少本机转写环境。已有文字也可以点「截图、流量表或文字」直接复盘。");
}
$("account").onclick = async () => {
  if(busy)return warn('请等待本场处理完成。')
  try{
    await status()
    box("复盘方式",'<p>录制、转写和弹幕识别都在本机完成。切换 AI 只影响后续分析，已有报告保持不变。</p>'+
      auth.providers.map(x=>'<button class="hist" data-provider="'+x.key+'" '+(x.available?'':'disabled')+'>'+'<span class="agentName">'+esc(x.label)+'<small>'+(x.key==='manual'?'适用任意 AI，复制材料后粘贴回复':x.key==='codex'?'自动复盘，支持读取抖音流量截图':'自动复盘，需登录命令行工具')+'</small></span><span>'+
        (x.available?(x.key===auth.provider?'当前使用':'选择'):'未检测到')+'</span></button>').join('')+
      '<p>自动复盘会将发言、弹幕和流量数据交给所选 AI，使用对应账号的额度。</p>')
    $("bd").querySelectorAll('[data-provider]').forEach(b=>b.onclick=async()=>{
      try{await api('provider',{key:b.dataset.provider});await status();warn();$("box").close()}
      catch(e){$("box").close();warn(e.message)}
    })
  }catch(e){warn(e.message)}
};
async function exchangeReview(id,starts=[]){
  const task=await api('exchange',{id,starts})
  if(task.session)return follow(task.session)
  box('复制给 AI','<p>把下方材料发给你的 AI，再将完整回复粘贴回来。材料包含发言和互动数据，请先检查内容。</p>'+
    '<textarea id="promptData" aria-label="复盘材料" readonly style="min-height:96px"></textarea>'+
    '<button id="copyTask">复制复盘材料</button><p>AI 回复</p>'+
    '<textarea id="replyData" aria-label="AI 回复" placeholder="粘贴完整 JSON" style="min-height:96px"></textarea>'+
    '<p id="exchangeError" role="alert"></p><button class="primary" id="applyReply">导入复盘结果</button>')
  $('promptData').value=task.prompt
  $('copyTask').onclick=async()=>{
    try{await navigator.clipboard.writeText(task.prompt);$('copyTask').textContent='已复制'}
    catch{$('promptData').select();$('copyTask').textContent='已选中，请手动复制'}
  }
  $('applyReply').onclick=async()=>{
    const answer=$('replyData').value.trim()
    if(!answer){$('exchangeError').textContent='请先粘贴 AI 回复。';return}
    try{
      const result=await api('exchange',{id,starts,answer})
      $('box').close()
      await follow(result.session)
    }catch(e){$('exchangeError').textContent=e.message}
  }
}
$("past").onclick = async () => {
  if (busy) return warn("当前场次结束后再查看历史。");
  await status();
  box(
    "我的直播",
    auth.history
      .map(
        (d) =>
          '<button class="hist" data-id="' +
          esc(d.id) +
          '">' +
          esc(d.title.replace("微信窗口","直播窗口")) +
          "<span>" +
          {
            ready: "查看",
            recording: "录制中",
            failed: "待处理",
            writing: "转写中",
            thinking: "复盘中",syncing:"同步中",
          }[d.state] +
          "</span></button>",
      )
      .join("") || "还没有本地记录。",
  );
  $("bd")
    .querySelectorAll("[data-id]")
    .forEach(
      (b) =>
        (b.onclick = async () => {
          $("box").close();
          await follow(await api("read", { id: b.dataset.id }));
        }),
    );
};
function fileChunk(blob) {
  if (!blob.size) return;
  writing = writing.then(async () => {
    if (uploadError) return;
    try {
      for (let i = 0; i < blob.size; i += 4 * 1024 * 1024)
        await api(
          "append/" + current.id,
          blob.slice(i, i + 4 * 1024 * 1024),
          true,
        );
    } catch (e) {
      uploadError = e;
      warn(e.message);
      if (recorder?.state === "recording") end();
    }
  });
}
function meter() {
  ctx = new AudioContext();
  ctx.resume();
  let input = ctx.createMediaStreamSource(stream),
    an = ctx.createAnalyser(),
    c = $("meter"),
    g = c.getContext("2d");
  input.connect(an);
  an.fftSize = 1024;
  let samples = new Uint8Array(an.fftSize),
    last = zero;
  function paint() {
    an.getByteTimeDomainData(samples);
    let volume = Math.sqrt(
      samples.reduce((s, x) => s + ((x - 128) / 128) ** 2, 0) / samples.length,
    );
    if (volume > 0.005) last = performance.now();
    let lost = performance.now() - last > 4500;
    $("level").textContent = lost
      ? "没有听到声音。请检查网页播放和共享音频，或改用「只录我的声音」。"
      : volume > 0.005
        ? "已听到声音 · 正在保存到本机"
        : "录制中 · 说句话检查音量";
    $("level").style.color = lost ? "#bd473c" : "";
    g.clearRect(0, 0, c.width, c.height);
    for (let i = 0; i < 60; i++) {
      g.fillStyle = i < Math.min(60, volume * 420) ? "#694be9" : "#e9e7f4";
      g.fillRect(20 + i * 10, 24, 6, 42);
    }
    wave = requestAnimationFrame(paint);
  }
  paint();
}
async function cleanMedia() {
  clearInterval(clockID);
  cancelAnimationFrame(wave);
  stream?.getTracks().forEach((x) => x.stop());
  stream = null;
  $("preview").srcObject = null;
  $("preview").hidden = true;
  if (ctx) await ctx.close().catch(() => {});
  ctx = null;
  if (unlock) await unlock.release().catch(() => {});
  unlock = null;
}
function watchAudience(session, video) {
  let last=-1, inFlight=false
  const tip=$('liveTip')
  tip.textContent='每 30 秒读取一次窗口顶部的在线人数。'
  return async elapsed=>{
    const slot=Math.floor(elapsed/30)
    if(slot<=last||inFlight||video.readyState<2||!video.videoWidth)return
    last=slot
    inFlight=true
    try{
      const frame=document.createElement('canvas')
      frame.width=2160
      const height=Math.round(video.videoHeight*.28)
      frame.height=Math.max(1,Math.round(height*frame.width/video.videoWidth))
      frame.getContext('2d').drawImage(video,0,0,video.videoWidth,height,0,0,frame.width,frame.height)
      const blob=await new Promise(resolve=>frame.toBlob(resolve,'image/png'))
      if(!blob)return
      const {on}=await api('online/'+session.id+'/'+Math.floor(elapsed*1000),blob,true)
      if(current===session&&recorder?.state==='recording'){
        tip.textContent=Number.isFinite(on)?tm(elapsed)+'　在线 '+num(on)+' 人':'暂未读到在线人数，请保持窗口顶部的在线数字可见。'
      }
    }catch{
      if(current===session&&recorder?.state==='recording')tip.textContent='在线人数将在录制结束后从回放补读。'
    }finally{inFlight=false}
  }
}
async function begin(practice=false) {
  warn();
  if (busy) return;
  const chosen = practice?"mic":mode;
  busy = true;
  $("go").disabled = true;
  try {
    if (!navigator.mediaDevices || !window.MediaRecorder)
      throw Error("请用桌面 Chrome 打开本页，再试一次。");
    if (chosen === "mic")
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    else {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 12, max: 20 }, width: { ideal: 1440 } },
        audio: chosen === "tab",
        selfBrowserSurface: "exclude",
        systemAudio: "exclude",
      });
      let v = stream.getVideoTracks()[0],
        surface = v.getSettings().displaySurface;
      if (surface === "monitor")
        throw Error("请选择直播窗口或直播间标签页，避免录入整个桌面。");
      if (
        chosen === "tab" &&
        (!stream.getAudioTracks().length || surface === "window")
      )
        throw Error(
          "没有共享标签页音频。请选 Chrome 标签页并勾选共享音频。若是直播伴侣或微信客户端，选「直播窗口」。",
        );
      if (chosen === "window") {
        for (let tr of stream.getAudioTracks()) {
          stream.removeTrack(tr);
          tr.stop();
        }
        let mic = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.addTrack(mic.getAudioTracks()[0]);
      }
      if (v.readyState === "ended") throw Error("窗口已关闭，请重试。");
      $("preview").srcObject = stream;
      $("preview").hidden = false;
      $("preview")
        .play()
        .catch(() => {});
    }
    let type =
      chosen === "mic"
        ? "audio/webm;codecs=opus"
        : "video/webm;codecs=vp8,opus";
    if (!MediaRecorder.isTypeSupported(type))
      throw Error("这个浏览器不支持所需录制格式，请切换至桌面 Chrome。");
    recorder = new MediaRecorder(stream, {
      mimeType: type,
      videoBitsPerSecond: 1600000,
    });
    current = await api("begin", { mode: chosen,practice,platform });
    uploadError = null;
    writing = Promise.resolve();
    recorder.ondataavailable = (e) => fileChunk(e.data);
    recorder.onstop = async () => {
      await cleanMedia();
      await finish();
    };
    recorder.onerror = () => warn("录制中断，正在保存已录部分。");
    stream.getTracks().forEach((x) => (x.onended = end));
    zero = performance.now();
    current.recordedAt=Date.now()/1000;
    recorder.start(2500);
    $("timer").textContent = "00:00";
    $("label").textContent =
      chosen === "tab"
        ? "正在录制网页和原声"
        : chosen === "window"
          ? "正在录制直播窗口和麦克风"
          : "正在录制麦克风";
    $("end").disabled = false;
    $("stage").hidden=!practice
    $("liveTip").hidden=practice
    if(practice){
      $("label").textContent='试播演练 · 只录麦克风'
      $("stage").textContent='先介绍手边的一件东西，演示一个特点。'
    }
    show("record");
    const sample=bili&&chosen!=='mic'?watchAudience(current,$('preview')):null
    if(bili&&chosen==='mic')$('liveTip').hidden=true
    clockID = setInterval(
      () => {
        const t=(performance.now()-zero)/1000
        $("timer").textContent=tm(t)
        if(sample&&recorder.state==="recording")sample(t)
        if(practice){
          if(t>=90)return end()
          if(t>=30)$("stage").textContent=t<60?'介绍品牌或设计背景。':'说价格、包含什么，邀请观众提问。'
        }
      },
      250,
    );
    meter();
    if (navigator.wakeLock)
      navigator.wakeLock
        .request("screen")
        .then((v) => (unlock = v))
        .catch(() => {});
  } catch (e) {
    await cleanMedia();
    busy = false;
    show("setup");
    warn(
      e.name === "NotAllowedError"
        ? "尚未授权或已取消。请允许 Chrome 录制所选窗口或麦克风，也可以直接导入回放。"
        : e.message,
    );
  } finally {
    $("go").disabled = false;
  }
}
function end() {
  if (recorder?.state === "recording") {
    $("end").disabled = true;
    recorder.stop();
    waiting("正在保存这一场", "音视频只保存在本机。");
  }
}
$("go").onclick = ()=>begin();
$("practice").onclick=()=>begin(true);
$("end").onclick = end;
async function finish() {
  waiting("正在整理录音", "文件会保存在「我的直播」中。请保持本机服务开启。");
  try {
    await writing;
    if (uploadError) throw uploadError;
    await follow(await api("finish", { id: current.id, recordedAt:current.recordedAt,auto:true,douyin }));
  } catch (e) {
    busy = false;
    show("setup");
    warn(e.message);
  }
}
$("fileBtn").onclick = () => $("upload").click();
$("upload").onchange = async (e) => {
  let f = e.target.files[0];
  if (!f) return;
  warn();
  waiting("正在读取本机回放", "不会上传媒体。");
  try {
    current = await api("begin", {
      mode: "file",platform,
      ext: f.name.split(".").pop().toLowerCase(),
    });
    writing = Promise.resolve();
    uploadError = null;
    fileChunk(f);
    await finish();
  } catch (err) {
    busy = false;
    show("setup");
    warn(err.message);
  }
  e.target.value = "";
};
$("textBtn").onclick = async () => {
  warn();
  current = await api("begin", { mode: "text" });
  display();
  $("chartBox").open=true; $("traffic").scrollIntoView();
};
async function follow(d) {
  clearTimeout(sessionTimer);
  current = d;
  warn();
  if (["writing", "thinking","syncing"].includes(d.state)) {
    let trans = d.state === "writing";
    waiting(
      trans ? "本机正在转写口播" : "正在整理本场复盘",
      trans
        ? "完成后整理本场数据。"
        : "正在整理值得回听的原话和下次可直接使用的说法。",
    );
    if(d.state==="syncing")waiting(winHost||d.platform==='wx'||d.platform==="bili"?"正在识别弹幕":"正在同步抖音复盘",d.progress||"请稍等");
    sessionTimer = setTimeout(async () => {
      try {
        await follow(await api("read", { id: d.id }));
      } catch (err) {
        busy = false;
        show("setup");
        warn(err.message);
      }
    }, 1350);
  } else if(d.mode!=="text" || d.result) renderReport(d); else display();
}
function playAt(t) {
  let el = players.find((x) => !x.hidden);
  if (el) {
    el.currentTime = t;
    el.play().catch(() => warn("请先按播放器的播放键。"));
    el.scrollIntoView({ block: "nearest" });
  }
}
function display() {
  let d = current; resetPicture();
  busy = false;
  show("review");
  $("extras").open = false;
  $("numbers").value = $("chats").value = "";
  $("sessionName").textContent = d.title.replace("微信窗口","直播窗口");
  $("heading").textContent = "导入数据";
  players = [$("player"), $("audio")];
  for (let x of players) {
    x.pause();
    x.hidden = true;
    x.removeAttribute("src");
    x.load();
  }
  if (d.file) {
    let el =
      players[
        /\.(m4a|mp3|wav|aac|flac|ogg)$/.test(d.file) || d.mode === "mic" ? 1 : 0
      ];
    el.hidden = false;
    el.src = "/play/" + d.id;
  }
  $("retry").hidden = !d.file || !["failed", "recording"].includes(d.state);
  $("lines").value = d.lines
    .map((x) => tm(x.t) + " " + x.text.replace(/\n/g, " "))
    .join("\n");
  $("screenText").hidden = !d.file || $("player").hidden;
  $("screenText").open = false;
  $("choices").replaceChildren();
  $("checked").hidden = true;
  $("extract").value = "";
  signals = d.signals;
  let hold=d.check||[]
  $('pending').hidden=!hold.length
  $('pending').querySelector('summary').textContent='待回听 '+hold.length+' 段 · 默认不发送'
  $('pending').querySelector('div').innerHTML=hold.map((x,i)=>'<p><button data-listen="'+i+'">▶ '+tm(x.t)+'</button> '+esc(x.text)+'</p>').join('')
  $('pending').querySelectorAll('button').forEach(b=>b.onclick=()=>playAt(hold[+b.dataset.listen].t))
  if(!hold.length && d.file && !d.result){
    const short=d.lines.filter(x=>x.text.replace(/[，。？！、,.?!\s]/g,'').length<3||/(.{1,6})\1{5,}/.test(x.text))
    if(short.length){
      $('lines').value=d.lines.filter(x=>!short.includes(x)).map(x=>tm(x.t)+' '+x.text).join('\n')
      $('pending').hidden=false
      $('pending').querySelector('summary').textContent='短句与疑似重复 '+short.length+' 段 · 需要时回听后复制'
      $('pending').querySelector('div').innerHTML=short.map((x,i)=>'<p><button data-listen="'+i+'">▶ '+tm(x.t)+'</button> '+esc(x.text.slice(0,90))+'</p>').join('')
      $('pending').querySelectorAll('button').forEach(b=>b.onclick=()=>playAt(short[+b.dataset.listen].t))
    }
  }
  if(pendingDraft?.id===d.id){$("lines").value=pendingDraft.draft;pendingDraft=null}
  previewSignals();
  $("outcome").hidden = !d.result;
  $("draft").hidden = !!d.result;
  if (d.result) {
    let a = d.result;
    $("outcome").innerHTML =
      '<section><div class="between"><h2>本场建议</h2><small>AI 生成 · 请核对原片</small></div><p>' +
      esc(a.verdict) +
      "</p>" + (a.quality?'<div class="next"><b>数据质量</b><p>'+esc(a.quality)+'</p><b>流量解读</b><p>'+esc(a.traffic)+'</p></div>':'')+
      (a.flags||[]).map(x=>{const line=d.lines.find(y=>y.id===x.id);return line?'<div class="example"><b>待核对</b> '+(d.file?'<button data-time="'+line.t+'">▶ '+tm(line.t)+'</button>':'')+esc(line.text)+'<p>'+esc(x.reason)+'</p></div>':''}).join('')+
      a.points
        .map((x) => {
          let l = d.lines.find((y) => y.id === x.id);
          if (!l) return "";
          return (
            '<div class="point"><div class="example">' +
            (d.file
              ? '<button data-time="' + l.t + '">▶ ' + tm(l.t) + "</button>"
              : "") +
            esc(l.text) +
            "</div><p>" +
            esc(x.observation) +
            '</p><b class="purple">下次可以这样说</b><p>' +
            esc(x.rewrite) +
            "</p></div>"
          );
        })
        .join("") +
      '<div class="next"><b>下场只试一件事</b>\n' +
      esc(a.next_test) +
      '</div><p></p><div class="row"><button id="again">修改话术或数据</button><button id="print">打印复盘</button></div></section>';
    $("outcome")
      .querySelectorAll("[data-time]")
      .forEach((b) => (b.onclick = () => playAt(+b.dataset.time)));
    $("again").onclick = () => {
      $("draft").hidden = false;
      $("draft").scrollIntoView();
    };
    $("print").onclick = () => window.print();
  }
  if (d.error) warn(d.error);
  window.scrollTo(0, 0);
}
function parsed() {
  const s = $("lines").value.trim();
  if(!s && signals.length)return []; if(!s)throw Error("请先添加截图读数、流量表或话术。");
  if (/\d\d:\d\d[,.]\d+\s*-->/.test(s)) return texts(s, "lines");
  return s
    .split(/\n+/)
    .map((v, i) => {
      let m = v.match(/^((?:\d+:){1,2}\d{2}(?:\.\d+)?)\s+(.+)/);
      return { t: m ? clock(m[1]) : 0, text: m ? m[2].trim() : v.trim() };
    })
    .filter((x) => x.text);
}
async function send(ai) {
  warn();
  try {
    let lines = parsed();
    current = await api("draft", { id: current.id, lines, signals });
    if (ai) {
      if(manualMode())return await exchangeReview(current.id);
      waiting("生成复盘", "正在提交已核对的内容。");
      await follow(await api("analyze", { id: current.id }));
    } else {
      display();
      $("sessionName").textContent += " · 已保存在本机";
    }
  } catch (e) {
    busy = false;
    show("review");
    warn(e.message);
  }
}
$("send").onclick = () => send(true);
$("localSave").onclick = () => send(false);
$("retry").onclick = async () => {
  try {
    await follow(await api("finish", { id: current.id, recordedAt:current.recordedAt,auto:true,douyin }));
  } catch (e) {
    warn(e.message);
  }
};
$("new").onclick = () => {
  players.forEach((x) => x.pause());
  warn();
  show("setup");
  $("extras").open = false;
  $("numbers").value = $("chats").value = "";
  status();
};
$("saveText").onclick = () => {
  let a = document.createElement("a"),
    s = current.result;
  const txt = [
    current.title,
    s?.verdict,s?.quality,s?.traffic,...(s?.flags||[]).map(x=>"待回听 · "+x.reason),
    ...(s?.points || []).map((x) => {
      let l = current.lines.find((y) => y.id === x.id);
      return (
        tm(l.t) +
        "　" +
        l.text +
        "\n" +
        x.observation +
        "\n建议说法　" +
        x.rewrite
      );
    }),
    s?.next_test,
    $("traffic").innerText, signals.map((x) => x.text).join("\n"),
    "口播原文",
    $("lines").value,
  ]
    .filter(Boolean)
    .join("\n\n");
  a.href = URL.createObjectURL(new Blob([txt], { type: "text/plain" }));
  a.download = "映场-" + current.id + ".txt";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
};
function previewSignals() {
  drawAudience();
  $("extraPreview").innerHTML = signals.length
    ? esc(signals.map((x) => x.text).join("\n")) +
      '<button id="clearSignals">移除</button>'
    : "";
  if (signals.length)
    $("clearSignals").onclick = () => {
      signals = [];
      previewSignals();
    };
}
$("calc").onclick = async () => {
  try {
    warn();
    let f = $("numbers").files[0],
      c = $("chats").files[0],
      out = [];
    if (f) {
      let src=csv(await f.text())
      let onlyOnline=src[0]['离开人数']==null && src[0].leave==null && src[0]['在线人数']!=null
      if(onlyOnline&&src.some(x=>!/^\d+$/.test(x['在线人数'])))throw Error('在线人数应为非负整数。')
      let {rows,step}=metrics(onlyOnline?src.map(x=>({...x,leave:'0'})):src);
      if(onlyOnline) rows.forEach(x=>{x.b=null})
      if(src[0]['在线人数']!=null)rows.forEach((x,i)=>{
        let v=src[i]['在线人数']
        if(!/^\d+$/.test(v))throw Error('在线人数应为非负整数。')
        x.on=+v
      })
      out.push({flow:rows,step,relative:true,text:'流量表 · 每 '+step+' 秒，按录制起点对齐。'+(onlyOnline?'缺少离开记录。':'')})

      for (let k of ["a", "b"]) {
        let r = ranks(rows, k, 1)[0];
        if (r)
          out.push({
            text:
              tm(r.t) +
              " 至 " +
              tm(r.t + step) +
              (k === "a" ? " 进入最多" : " 离开最多") +
              "，进入 " +
              r.a +
              " 人次，" + (r.b==null?"离开未提供。":"离开 "+r.b+" 人次。"),
          });
      }
    }
    if (c) {
      let cs = texts(await c.text(), "chats"),
        map = new Map();
      const events=cs.map(x=>({t:x.t,msg:x.text}))
      const traffic=out.find(s=>s.flow)
      if(traffic){
        const end=traffic.flow.length*traffic.step
        if(events.at(-1).t>=end)throw Error('弹幕时间超出流量表范围，请检查两张表的录制起点。')
        traffic.aligned={start:0,end,events}
      }
      cs.forEach((x) => {
        let t = Math.floor(x.t / 30) * 30;
        if (!map.has(t)) map.set(t, []);
        map.get(t).push(x.text);
      });
      if(!traffic){
        const end=(Math.floor(events.at(-1).t/30)+1)*30
        if(end>86400)throw Error('请检查弹幕时间，单场最长 24 小时。')
        const flow=Array.from({length:end/30},(_,i)=>({t:i*30,messages:map.get(i*30)?.length||0}))
        out.push({flow,step:30,relative:true,chatOnly:true,aligned:{start:0,end,events},text:'弹幕记录 · 每 30 秒统计'})
      }
      let [t, v] = [...map].sort((a, b) => b[1].length - a[1].length)[0];
      out.push({
        text:
          tm(t) +
          " 起 30 秒评论最多，共 " +
          v.length +
          " 条。摘录 " +
          v
            .slice(0, 5)
            .map((x) => x.slice(0, 80))
            .join(" / "),
      });
    }
    if (!out.length) throw Error("请先选择数据文件。");
    signals = signals.filter((x) => x.screen).concat(out);
    previewSignals();
  } catch (err) {
    warn(err.message);
  }
};
window.addEventListener("beforeunload", (e) => {
  if (recorder?.state === "recording") {
    e.preventDefault();
    e.returnValue = "";
  }
});
status().catch((e) => warn(e.message));
$("scan").onclick = async () => {
  const sid = current.id,
    el = $("choices");
  $("scan").disabled = true;
  el.textContent = "正在本机读取，每 30 秒取一帧。你可以先校对话术。";
  try {
    let shots = await api("screen", { id: sid });
    if (current.id !== sid) return;
    el.replaceChildren();
    for (let x of shots) {
      if (!x.lines.length) continue;
      let frame = document.createElement("details"),
        title = document.createElement("summary");
      title.textContent =
        "约 " +
        tm(x.t) +
        " · " +
        x.lines.length +
        " 行　" +
        x.lines
          .filter((s) => /在线|观看|人看|评论/.test(s))
          .slice(0, 2)
          .join("　")
          .slice(0, 48);
      frame.append(title);
      for (let line of x.lines) {
        let b = document.createElement("button");
        b.textContent = line;
        b.onclick = () => {
          let row = tm(x.t) + " " + line;
          if (!$("extract").value.split("\n").includes(row))
            $("extract").value += ($("extract").value ? "\n" : "") + row;
          b.classList.add("chosenLine");
        };
        frame.append(b);
      }
      el.append(frame);
    }
    if (!el.children.length)
      el.textContent = "没有读到文字。可以继续复盘口播。";
    else {
      el.firstChild.open = true;
      $("checked").hidden = false;
    }
  } catch (e) {
    el.textContent = e.message;
  } finally {
    $("scan").disabled = false;
  }
};
$("accept").onclick = () => {
  let s = $("extract").value.trim();
  signals = signals.filter((x) => !x.screen);
  if (s)
    signals.push({
      screen: true,
      text: "录屏抽样（时间为约数，不能当作完整评论或进出人次）\n" + s,
    });
  previewSignals();
  $("screenText").open = false;
  $("extraPreview").scrollIntoView({ block: "nearest" });
};
function drawAudience(){
 let box=$('traffic'), s=signals.find(x=>x.flow), rows=s?.flow||[]
 box.innerHTML='<div class="between"><h2>观众进出</h2><button id="changeFlow">导入流量表</button></div>'
 $('changeFlow').onclick=()=>{$('draft').hidden=false;$('extras').open=true;$('extras').scrollIntoView()}
 if(!winHost && current.file && ['mic','window','tab'].includes(current.mode) && current.state==='ready'){
   box.insertAdjacentHTML('afterbegin','<div class="syncMinute"><button id="syncRoom" class="primary">同步抖音复盘</button><p>请先打开直播伴侣的「直播已结束」页面。同步时会切换窗口并移动鼠标，读完后自动返回。只在本机处理。</p><small>录制直播伴侣标准窗口时，可识别右下角评论。只录声音时仅对齐话术。</small></div>')
   $('syncRoom').onclick=async()=>{
     if(s&&!confirm('重新读取将替换本场流量及关联评论，并清除旧点评。首次同步前的版本会保存在本机。继续吗？'))return
     let original=current.id
     let draft=$('lines').value
     try{
       $('syncRoom').disabled=true
       let state=await api('sync',{id:original})
       if(current.id!==original)return
       await follow(state)
       pendingDraft={id:original,draft}
     }catch(e){warn(e.message);if($('syncRoom'))$('syncRoom').disabled=false}
   }
 }
 if(!rows.length){box.insertAdjacentHTML('beforeend','<p>进入、离开均未提供。仅有录音或观看数截图时无法还原进出。</p><small>抖音直播伴侣 → 直播回放分析 → 观众进出。支持导入进入和在线两列，缺少离开时保留空白。</small>');return}
 if(s.chatOnly){box.innerHTML='<h2>观众互动</h2><p>已导入 '+s.aligned.events.length+' 条弹幕</p>';return}
 if(s.aligned&&!s.relative)showAligned(box,s)
 let valid=k=>rows.filter(x=>Number.isFinite(x[k])),all=k=>s.snapshot?valid(k).length>0:valid(k).length===rows.length,best=k=>all(k)&&ranks(rows,k,1)[0]
 let kset=[['a','进入','#6047da'],['b','离开','#cc503c'],['on','在线','#158774']]
 let max=Math.max(1,...rows.flatMap(x=>[x.a,x.b,x.on]))
 let name=x=>x.label||tm(x.t)
 let body='<div class="flowCards">'+kset.map(([k,n,c])=>'<div><small>'+n+(s.snapshot?'样本最大值':k==='on'?'峰值':'合计')+'</small><strong style="color:'+c+'">'+(all(k)?(s.snapshot||k==='on'?Math.max(...valid(k).map(x=>x[k])):sum(rows,k)):'未提供')+'</strong></div>').join('')+'</div>'
 body+='<div class="flowTrack">'+rows.map(x=>'<div title="'+esc(name(x))+'">'+kset.filter(([k])=>Number.isFinite(x[k])).map(([k,n,c])=>'<i style="background:'+c+';height:'+Math.max(2,x[k]/max*74)+'px"></i>').join('')+'</div>').join('')+'</div><div class="between"><small>'+esc(name(rows[0]))+'</small><small>'+esc(name(rows.at(-1)))+'</small></div>'
 body+='<p>'+esc(s.text)+'</p>'
 for(let [k,n] of kset.slice(0,2)){let x=best(k);if(x)body+='<b>'+n+(s.snapshot?'样本最高　':'峰值　')+esc(name(x))+' · '+x[k]+' 人</b>　'}
 body+='<details '+(rows.length<10?'open':'')+'><summary>逐段明细 · '+rows.length+' 个时点</summary><table><tr><th>时点</th><th>进入</th><th>离开</th><th>在线</th></tr>'+rows.map((x,i)=>'<tr><td>'+(x.label||!current.file?esc(name(x)):'<button data-idx="'+i+'">▶ '+esc(name(x))+'</button>')+'</td><td>'+esc(x.a??'—')+'</td><td>'+esc(x.b??'—')+'</td><td>'+esc(x.on??'—')+'</td></tr>').join('')+'</table></details>'
 box.insertAdjacentHTML('beforeend',body)
 box.querySelectorAll('[data-idx]').forEach(b=>b.onclick=()=>playAt(rows[+b.dataset.idx].t))
}
let requested=new URLSearchParams(location.search).get('session')
if(requested)api('read',{id:requested}).then(follow).catch(e=>warn(e.message))
let imageBlob=null;
function resetPicture(){
 imageBlob=null;$('picPanel').hidden=true;$('chartBox').open=false;$('picture').value='';$('picRows').replaceChildren()
}
$('picture').onchange=async e=>{
 let f=e.target.files[0];imageBlob=null;$('picPanel').hidden=true;$('picRows').replaceChildren()
 if(!f)return
 try{
 const bmp=await createImageBitmap(f),cn=document.createElement('canvas'),scale=Math.min(1,2200/Math.max(bmp.width,bmp.height))
 cn.width=Math.round(bmp.width*scale);cn.height=Math.round(bmp.height*scale)
 cn.getContext('2d').drawImage(bmp,0,0,cn.width,cn.height);bmp.close()
 const blob=await new Promise(resolve=>cn.toBlob(resolve,'image/png'))
 if($('picture').files[0]!==f)return
 if(!blob||blob.size>8000000)throw Error('截图太大，请裁剪到图表范围。')
 imageBlob=blob;$('picView').src=cn.toDataURL();$('picPanel').hidden=false
 }catch(e){warn(e.message)}
}
$('readChart').onclick=async()=>{
 const original=imageBlob,el=$('picRows')
 if(!original)return
 $('readChart').disabled=true;el.textContent='正在识别明确标注的读数…'
 try{
 let r=await api('chart',original,true)
 if(original!==imageBlob)return
 el.textContent=r.note
 if(!r.rows.length)return
 const grid=document.createElement('table')
 grid.innerHTML='<tr><th>时刻</th><th>进入</th><th>在线</th><th>离开</th></tr>'+r.rows.map(x=>'<tr>'+['time','enter','online','leave'].map(k=>'<td><input placeholder="未知" value="'+esc(x[k])+'"></td>').join('')+'</tr>').join('')
 el.append(grid)
 let btn=document.createElement('button');btn.textContent='核对无误，加入本场'
 btn.onclick=()=>{
 try{
 const old=signals.find(s=>s.flow)
 let rows=old?.snapshot?[...old.flow]:[]
 for(let tr of [...grid.rows].slice(1)){
 let [label,a,on,b]=[...tr.querySelectorAll('input')].map(i=>i.value.trim())
 if(!/^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(label)||![a,b,on].some(Boolean)||[a,b,on].some(x=>!/^\d{0,9}$/.test(x)))throw Error('请核对时分秒和人数，未知留空。')
 if(rows.some(x=>x.label===label))throw Error('该时刻已经录入，请勿重复添加。')
 rows.push({label,a:a?+a:null,b:b?+b:null,on:on?+on:null})
 }
 if(old&&!old.snapshot&&!confirm('改用截图会替换页面上现有的流量表，继续吗？'))return
 rows.sort((a,b)=>a.label.localeCompare(b.label))
 signals=signals.filter(s=>!s.flow&&!s.text.includes('进入最多')&&!s.text.includes('离开最多'))
 signals.push({snapshot:true,flow:rows,text:'截图核对 · 仅含选取的读数，不是全场统计。时钟与录屏时间未校准，不关联具体原话。'})
 $('draft').hidden=false;previewSignals();resetPicture();$('traffic').scrollIntoView()
 }catch(e){warn(e.message)}}
 el.append(btn)
 }catch(e){el.textContent=e.message}finally{$('readChart').disabled=false}
}

function showAligned(box,s){
 const {start,end,events}=s.aligned
 const stamp=t=>new Date(Math.round(t)*1000).toISOString().slice(11,19)
 const rows=s.flow, secs=r=>r.sec??clock(r.label)
 let body='<h2>同一分钟里发生了什么？</h2><small>北京时间 · 点时间回看原片。口播按开始时间归组，评论按首次可见时间记录。观众端延迟尚未测量。</small>'
 for(let [i,r] of rows.entries()){
   let t=secs(r),n=rows[i+1]
   if(t+60<=start||t>=end)continue
   let ok=n&&secs(n)-t===60&&[r.a,r.on,n.on].every(Number.isFinite)
   let loss=ok?r.on+r.a-n.on:null
   let closing=t+60>end || !n
   let items=current.lines.map(l=>({t:l.t,msg:l.text})).concat(events.map(e=>({...e,feedback:true}))).filter(e=>start+e.t>=t&&start+e.t<Math.min(t+60,end)).sort((a,b)=>a.t-b.t)
   let entry=e=>'<p><button data-jump="'+Math.max(0,e.t-1)+'">▶ '+stamp(start+e.t)+'</button> '+(e.feedback?'<strong style="color:#087764">评论　'+esc(e.msg)+'</strong>':'口播　'+esc(e.msg))+'</p>'
   let featured=items.filter(e=>e.feedback)
   let talk=items.filter(e=>!e.feedback)
   body+='<article class="syncMinute"><b>'+esc(r.label.slice(0,5))+'　进入 '+(r.a??'—')+'　在线 '+(r.on??'—')+' → '+(ok?n.on:'—')+'　估算离开 '+(closing||loss===null||loss<0?'—':loss)+'　评论人数 '+(r.commenters??'—')+'</b>'+
   (closing?'<div>区间覆盖不全，暂不估算</div>':t<start?'<div>录屏从本分钟中途开始</div>':'')+
   (t+60<=end&&end-t-60<10?'<div>紧邻录制结束，不能判断离开原因</div>':'')+featured.map(entry).join('')+(talk.length?'<details><summary>口播与评论按时间展开 · '+talk.length+' 段口播</summary>'+items.map(entry).join('')+'</details>':'')+'</article>'
 }
 box.insertAdjacentHTML('beforeend',body+'<small>按本分钟在线 + 本分钟进入 − 下一分钟在线估算。进入按人次、在线按分钟起点计算的假设尚未得到平台确认。分钟数据无法定位具体退出秒数。</small>')
 box.querySelectorAll('[data-jump]').forEach(b=>b.onclick=()=>playAt(+b.dataset.jump))
}
