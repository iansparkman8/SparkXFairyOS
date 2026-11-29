/* Ara Ears v1.2.0 — speech→text only. No deps, no CDN, no audio capture by our code.
   Uses Web Speech API. Prefers on-device (processLocally). Cloud STT only after a named one-time notice.
   Hands-free (opt-in): listen→submit→wait→re-listen; NEVER auto-starts — visitor tap required. */
(function(root,f){var E=f(root);if(typeof module==="object"&&module.exports)module.exports=E;root.AraEars=E})(typeof window!=="undefined"?window:this,function(w){
"use strict";
var KEY="ara-ears-cloud-ok",HIDE="ara-ears-hidden",MAX_MS=8000,SETTLE=250,GAP_MS=15000,GRACE_MS=600,HF_DEFAULT_MS=120000,TAP_DEBOUNCE_MS=350,STOPPED_MS=1500;
var UA=(w.navigator&&w.navigator.userAgent)||"",APPLE=/Safari/.test(UA)&&!/Chrome|Chromium|Edg/.test(UA);
var EDGE=/Edg/.test(UA);
var CLOUD_TEXT=APPLE?"Safari may send speech to Apple for text. Ara stores nothing. Allow, or type instead.":EDGE?"Edge may send speech to Microsoft for text. Ara stores nothing. Allow, or type instead.":"This browser may send speech to Google for text. Ara stores nothing. Allow, or type instead.";
var S={m:null,rec:null,listening:false,speaking:false,timer:null,localOk:null,offs:[],vt:null,mode:null,lastTapAt:0,stopClear:null};
var HF={active:false,state:"idle",startedAt:0,maxMs:HF_DEFAULT_MS,emptyTurns:0,err429:0,lastSubmit:0,speakingEndedAt:0,gotFinal:false,suppressEmpty:false,ticker:null,pill:null};
function SR(){return w.SpeechRecognition||w.webkitSpeechRecognition||null}
function supported(){return !!SR()}
function ss(k,v){try{if(v===undefined)return w.sessionStorage.getItem(k);w.sessionStorage.setItem(k,v)}catch(e){return null}}
function qget(q,k){try{return new URLSearchParams(q).get(k)}catch(e){return null}}
function shouldEnable(o){o=o||{};if(o.flag===true)return true;var q=o.query!=null?o.query:(w.location?w.location.search:"");return qget(q,"ears")==="1"}
function shouldEnableHandsFree(o){o=o||{};var q=o.query!=null?o.query:(w.location?w.location.search:"");
 if(!shouldEnable({flag:o.earsFlag,query:q}))return false;if(o.flag===true)return true;return qget(q,"earsHF")==="1"}
function canLocal(){var C=SR();if(!C)return false;try{return "processLocally" in C.prototype}catch(e){return false}}
function voiceSpeaking(){return S.speaking||!!(w.__araVoice&&w.__araVoice.speaking===true)||!!(w.__voice&&w.__voice.speaking===true)}
function chatIdle(){var c=w.__chat;if(c&&c.state){var st=String(c.state);if(st==="thinking"||st==="sending"||st==="busy")return false;return true}
 var m=S.m;if(m&&m.form){if(m.form.getAttribute("aria-busy")==="true")return false;var go=w.document&&w.document.getElementById("chatgo");if(go&&go.disabled)return false}return true}
function on(t,ev,fn,o){t.addEventListener(ev,fn,o);S.offs.push(function(){t.removeEventListener(ev,fn,o)})}
function clearStopMsg(){clearTimeout(S.stopClear);S.stopClear=null}
function setUI(l){var m=S.m;if(!m)return;m.btn.setAttribute("aria-pressed",l?"true":"false");m.btn.classList.toggle("ears-listening",l);m.btn.setAttribute("aria-label",HF.active?(l?"Listening — tap to stop hands-free":"Hands-free on — tap to stop"):(l?"Stop listening":"Talk to Ara"));
 if(m.status){m.status.classList.toggle("ears-listening",!!l);m.status.hidden=!l&&!m.status.dataset.msg&&!HF.active;m.status.textContent=l?"Listening…":(m.status.dataset.msg||"")}
 if(m.o.onListening)try{m.o.onListening(l)}catch(e){}}
function say(t){var m=S.m;if(!m||!m.status)return;clearStopMsg();m.status.dataset.msg=t||"";m.status.textContent=t||(S.listening?"Listening…":"");m.status.hidden=!t&&!S.listening&&!HF.active}
function err(c){var m=S.m;if(m&&m.o.onError)try{m.o.onError(c)}catch(e){}}
function hideMic(){var m=S.m;if(!m)return;m.btn.hidden=true;if(m.hfBtn)m.hfBtn.hidden=true;ss(HIDE,"1")}
function fmtLeft(ms){var s=Math.max(0,Math.ceil(ms/1000)),m=Math.floor(s/60);s=s%60;return m+":"+(s<10?"0":"")+s}
function setHfState(st){HF.state=st;updatePill();var m=S.m;if(!m||!m.status)return;
 var msg="";if(st==="listening")msg="Hands-free on — listening · tap to stop";
 else if(st==="waiting-for-reply")msg="Ara is thinking…";
 else if(st==="speaking-blocked")msg="Ara is speaking…";
 else if(st==="throttled")msg="One moment…";
 else if(st==="ended")msg="Hands-free ended";
 if(st!=="idle"){m.status.dataset.msg=msg;m.status.textContent=msg;m.status.hidden=false;m.status.classList.toggle("ears-listening",st==="listening")}
 if(m.hfBtn){m.hfBtn.setAttribute("aria-pressed",HF.active&&st!=="ended"&&st!=="idle"?"true":"false");m.hfBtn.classList.toggle("ears-hf-active",HF.active&&st!=="ended"&&st!=="idle")}}
function updatePill(){var m=S.m;if(!m||!HF.pill)return;var left=HF.maxMs-(Date.now()-HF.startedAt);var lab=HF.pill.querySelector(".ears-hf-label");
 if(!HF.active||HF.state==="ended"||HF.state==="idle"){HF.pill.hidden=true;return}
 HF.pill.hidden=false;var st=HF.state,extra=st==="listening"?"listening":st==="waiting-for-reply"?"thinking":st==="speaking-blocked"?"Ara speaking":st==="throttled"?"one moment":"";
 if(lab)lab.textContent="Hands-free on · "+fmtLeft(left)+(extra?" · "+extra:"");
 HF.pill.setAttribute("data-state",st)}
function showPill(){var m=S.m,d=w.document;if(!m)return;if(HF.pill){HF.pill.hidden=false;updatePill();return}
 var p=d.createElement("div");p.className="ears-hf-pill";p.setAttribute("role","status");p.setAttribute("aria-live","polite");
 var lab=d.createElement("span");lab.className="ears-hf-label";lab.textContent="Hands-free on";
 var stop=d.createElement("button");stop.type="button";stop.className="ears-hf-stop";stop.textContent="Stop";stop.setAttribute("aria-label","Stop hands-free");
 stop.onclick=function(){stopHandsFree("tap")};p.appendChild(lab);p.appendChild(stop);
 (m.form&&m.form.parentNode?m.form.parentNode:m.btn.parentNode).insertBefore(p,m.form?m.form.nextSibling:m.btn.nextSibling);HF.pill=p;updatePill()}
function hidePill(){if(HF.pill){HF.pill.hidden=true}}
function showStopped(){var m=S.m;if(!m||!m.status||HF.active)return;clearStopMsg();m.status.dataset.msg="Stopped";m.status.textContent="Stopped";m.status.hidden=false;m.status.classList.remove("ears-listening");
 S.stopClear=setTimeout(function(){if(!S.listening&&!HF.active&&m.status&&m.status.dataset.msg==="Stopped"){m.status.dataset.msg="";m.status.textContent="";m.status.hidden=true}},STOPPED_MS)}
function stop(opts){opts=opts||{};clearTimeout(S.timer);S.timer=null;clearInterval(S.vt);S.vt=null;var r=S.rec;S.rec=null;var was=S.listening;if(r){r.onresult=r.onend=r.onerror=null;try{r.abort()}catch(e){}}if(was){S.listening=false;setUI(false);if(opts.quiet){/* leave status to caller */}else if(opts.msg!=null){say(opts.msg)}else if(!HF.active)showStopped()}}
function deliver(t){var m=S.m;if(!m)return;t=String(t||"").trim().slice(0,m.maxLen);if(!t)return;m.input.value=t;m.input.dispatchEvent(new Event("input",{bubbles:true}));
 if(m.o.onText)try{m.o.onText(t)}catch(e){}
 if(HF.active){HF.lastSubmit=Date.now();HF.emptyTurns=0;HF.gotFinal=true;setHfState("waiting-for-reply")}
 if(m.o.autoSend!==false&&m.form){if(m.form.requestSubmit)m.form.requestSubmit();else m.form.dispatchEvent(new Event("submit",{cancelable:true,bubbles:true}))}}
function tryBargeIn(){var m=S.m,called=false;
 if(m&&m.o&&typeof m.o.onBargeIn==="function"){try{m.o.onBargeIn()}catch(e){}called=true}
 else if(w.__araVoice&&typeof w.__araVoice.stop==="function"){try{w.__araVoice.stop()}catch(e){}called=true}
 else if(w.__voice&&typeof w.__voice.stop==="function"){try{w.__voice.stop()}catch(e){}called=true}
 if(called){S.speaking=false;if(w.__araVoice)w.__araVoice.speaking=false;if(w.__voice)w.__voice.speaking=false}
 return called}
function start(local){var C=SR(),m=S.m;if(!C||!m)return;if(voiceSpeaking()){say("Ara is speaking — try again in a moment.");if(HF.active)setHfState("speaking-blocked");return}
 var r=new C();r.lang=m.lang;r.interimResults=true;r.continuous=false;r.maxAlternatives=1;
 if(local){try{r.processLocally=true}catch(e){local=false}}
 S.rec=r;S.mode=local?"local":"cloud";var done=false;HF.gotFinal=false;HF.suppressEmpty=false;clearStopMsg();
 r.onresult=function(e){var fin="",int="";for(var i=e.resultIndex;i<e.results.length;i++){var x=e.results[i];(x.isFinal?(fin+=x[0].transcript):(int+=x[0].transcript))}
  if(int&&m.status&&!fin)m.status.textContent=(HF.active?"Hands-free — ":"Listening… ")+int.slice(0,80);
  if(fin&&!done){done=true;HF.gotFinal=true;setTimeout(function(){stop({quiet:true});if(!HF.active){say("");if(m.status)m.status.hidden=true}deliver(fin)},SETTLE)}};
 r.onerror=function(e){var c=e&&e.error||"error";if(S.mode==="local"&&/language-not-supported|service-not-allowed|network/.test(c)){S.localOk=false;HF.suppressEmpty=true;stop({quiet:true});say("On-device listening isn't available here.");err("local-unavailable:"+c);if(HF.active){consent(function(){if(HF.active)start(false)})}return}
  var emptyLike=(c==="no-speech");HF.suppressEmpty=!emptyLike&&c==="aborted";stop({quiet:true});
  if(c!=="aborted"&&c!=="no-speech"){say(c==="not-allowed"?"Microphone blocked — you can type instead.":"Couldn't hear that — try again or type.");err(c);if(HF.active&&c==="not-allowed")stopHandsFree("error")}
  else{if(!HF.active)showStopped();if(HF.active&&emptyLike){HF.emptyTurns++;if(HF.emptyTurns>=2)stopHandsFree("empty");else setHfState("waiting-for-reply")}}};
 r.onend=function(){if(S.rec!==r)return;var countEmpty=HF.active&&HF.state==="listening"&&!HF.gotFinal&&!HF.suppressEmpty;var wasListen=S.listening;stop({quiet:true});
  if(countEmpty&&HF.active){HF.emptyTurns++;if(HF.emptyTurns>=2)stopHandsFree("empty");else setHfState("waiting-for-reply")}
  else if(!HF.active&&wasListen&&!HF.gotFinal){showStopped()}};
 try{r.start()}catch(e){S.rec=null;err("start-failed");if(HF.active)stopHandsFree("error");return}
 S.listening=true;say("");setUI(true);if(HF.active)setHfState("listening");S.timer=setTimeout(function(){if(S.listening){HF.suppressEmpty=false;stop()}},MAX_MS);S.vt=setInterval(function(){if(voiceSpeaking()){HF.suppressEmpty=true;stop();if(HF.active)setHfState("speaking-blocked")}},200)}
function consent(cb){var m=S.m;if(ss(KEY)==="1")return cb();if(m.box)return;var b=document.createElement("div");b.className="ears-consent";b.setAttribute("role","dialog");b.setAttribute("aria-label","Speech notice");
 var p=document.createElement("p");p.textContent=CLOUD_TEXT;var a=document.createElement("button");a.type="button";a.textContent="Allow";a.className="ears-allow";var n=document.createElement("button");n.type="button";n.textContent="Type instead";n.className="ears-deny";
 b.appendChild(p);b.appendChild(a);b.appendChild(n);m.form.parentNode.insertBefore(b,m.form.nextSibling);m.box=b;
 function close(){b.remove();m.box=null}a.onclick=function(){ss(KEY,"1");close();cb()};n.onclick=function(){close();hideMic();if(HF.active)stopHandsFree("consent");m.input.focus()}}
function beginHfListen(){if(!HF.active||S.listening||voiceSpeaking())return;if(Date.now()-HF.startedAt>=HF.maxMs)return stopHandsFree("timeout");
 var gap=HF.lastSubmit?GAP_MS-(Date.now()-HF.lastSubmit):0;if(gap>0){setHfState("throttled");return}
 if(!chatIdle()){setHfState("waiting-for-reply");return}
 if(HF.speakingEndedAt&&Date.now()-HF.speakingEndedAt<GRACE_MS)return;
 HF.gotFinal=false;setHfState("listening");
 if(canLocal()&&S.localOk!==false)start(true);else if(ss(KEY)==="1")start(false);else consent(function(){if(HF.active)start(false)})}
function hfTick(){if(!HF.active)return;var left=HF.maxMs-(Date.now()-HF.startedAt);if(left<=0)return stopHandsFree("timeout");updatePill();
 if(S.listening){setHfState("listening");return}
 if(voiceSpeaking()){setHfState("speaking-blocked");return}
 if(!chatIdle()){setHfState("waiting-for-reply");return}
 var gap=HF.lastSubmit?GAP_MS-(Date.now()-HF.lastSubmit):0;if(gap>0){setHfState("throttled");say("One moment…");return}
 if(HF.speakingEndedAt&&Date.now()-HF.speakingEndedAt<GRACE_MS)return;
 if(HF.state==="waiting-for-reply"||HF.state==="speaking-blocked"||HF.state==="throttled"||HF.state==="listening")beginHfListen()}
function startHandsFree(opts){opts=opts||{};if(!S.m||!supported())return false;if(HF.active)return true;
 HF.active=true;HF.startedAt=Date.now();HF.maxMs=opts.maxMs!=null?opts.maxMs:HF_DEFAULT_MS;HF.emptyTurns=0;HF.err429=0;HF.lastSubmit=0;HF.speakingEndedAt=0;HF.gotFinal=false;HF.suppressEmpty=false;
 showPill();setHfState("listening");
 if(canLocal()&&S.localOk!==false)start(true);else if(ss(KEY)==="1")start(false);else consent(function(){if(HF.active)start(false)});
 clearInterval(HF.ticker);HF.ticker=setInterval(hfTick,250);return true}
function stopHandsFree(reason){if(!HF.active&&HF.state==="idle")return;HF.active=false;clearInterval(HF.ticker);HF.ticker=null;HF.suppressEmpty=true;stop({quiet:true});
 setHfState("ended");say("Hands-free ended");hidePill();
 var m=S.m;if(m&&m.hfBtn){m.hfBtn.setAttribute("aria-pressed","false");m.hfBtn.classList.remove("ears-hf-active")}
 setTimeout(function(){if(!HF.active){HF.state="idle";say("");if(m&&m.status&&!S.listening){m.status.hidden=true;m.status.dataset.msg=""}}},2000);
 if(m&&m.o.onHandsFreeEnd)try{m.o.onHandsFreeEnd(reason||"stop")}catch(e){}}
function handsFreeState(){return HF.active?HF.state:(HF.state==="ended"?"ended":"idle")}
function tap(){var now=Date.now();if(now-S.lastTapAt<TAP_DEBOUNCE_MS)return;S.lastTapAt=now;
 if(HF.active)return stopHandsFree("tap");if(S.listening)return stop();
 if(voiceSpeaking()){if(tryBargeIn()){/* fall through to listen */}else{say("Ara is speaking — try again in a moment.");return}}
 if(canLocal()&&S.localOk!==false)return start(true);consent(function(){start(false)})}
function mount(o){o=o||{};unmount();var d=document,input=o.input||d.getElementById("chatin"),form=o.form||d.getElementById("chat");
 if(!supported()||!input||ss(HIDE)==="1"){if(o.onUnsupported)try{o.onUnsupported(supported()?"hidden":"unsupported")}catch(e){}return false}
 var btn=d.createElement("button");btn.type="button";btn.className="ears-mic";btn.setAttribute("aria-pressed","false");btn.setAttribute("aria-label","Talk to Ara");btn.title="Tap to talk (stops on its own)";btn.innerHTML='<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.9V21h2v-3.1A7 7 0 0 0 19 11z"/></svg>';
 var go=d.getElementById("chatgo"),par=o.buttonParent;if(par)par.appendChild(btn);else if(go&&go.parentNode)go.parentNode.insertBefore(btn,go);else input.parentNode.appendChild(btn);
 var st=o.status||d.createElement("div");if(!o.status){st.className="ears-status";st.setAttribute("aria-live","polite");st.hidden=true;form?form.appendChild(st):input.parentNode.appendChild(st)}
 S.m={o:o,input:input,form:form,btn:btn,status:st,ownStatus:!o.status,lang:o.lang||d.documentElement.lang||navigator.language||"en-US",maxLen:o.maxLen||500,hfBtn:null};S.lastTapAt=0;
 on(btn,"click",tap);on(d,"visibilitychange",function(){if(d.hidden){if(HF.active)stopHandsFree("hide");else stop()}});on(w,"blur",function(){if(HF.active)stopHandsFree("blur");else stop()});on(w,"pagehide",function(){if(HF.active)stopHandsFree("hide");else stop()});
 on(d,"keydown",function(e){if(e.key!=="Escape")return;if(HF.active)stopHandsFree("esc");else if(S.listening)stop()});
 on(input,"keydown",function(e){if(HF.active&&e.key&&e.key.length===1&&!e.ctrlKey&&!e.metaKey&&!e.altKey)stopHandsFree("type")});
 on(w,"chat:idle",function(){/* hfTick picks up */});on(w,"chat:429",function(){if(HF.active){HF.err429++;if(HF.err429>=2)stopHandsFree("429")}});
 var q=o.query!=null?o.query:(w.location?w.location.search:"");
 if(shouldEnableHandsFree({flag:o.handsFreeFlag,earsFlag:true,query:q})){var hf=d.createElement("button");hf.type="button";hf.className="ears-hf";hf.setAttribute("aria-pressed","false");hf.setAttribute("aria-label","Start hands-free conversation");hf.title="Hands-free (2 min, tap to stop)";hf.textContent="Hands-free";
  if(go&&go.parentNode)go.parentNode.insertBefore(hf,go);else btn.parentNode.insertBefore(hf,btn.nextSibling);
  S.m.hfBtn=hf;on(hf,"click",function(){if(HF.active)stopHandsFree("tap");else startHandsFree({maxMs:o.handsFreeMaxMs||HF_DEFAULT_MS})})}
 return true}
function unmount(){if(HF.active)stopHandsFree("unmount");clearInterval(HF.ticker);HF.ticker=null;clearStopMsg();stop({quiet:true});S.offs.forEach(function(f){f()});S.offs=[];var m=S.m;if(m){m.btn.remove();if(m.hfBtn)m.hfBtn.remove();if(m.ownStatus)m.status.remove();if(m.box)m.box.remove()}if(HF.pill){HF.pill.remove();HF.pill=null}S.m=null;HF.active=false;HF.state="idle";S.lastTapAt=0}
function setSpeaking(v){var was=S.speaking;S.speaking=!!v;if(S.speaking){if(S.listening)HF.suppressEmpty=true;stop();if(HF.active)setHfState("speaking-blocked")}
 else if(was&&HF.active){HF.speakingEndedAt=Date.now()}}
return{version:"1.2.0",supported:supported,shouldEnable:shouldEnable,shouldEnableHandsFree:shouldEnableHandsFree,canLocal:canLocal,mount:mount,stop:stop,unmount:unmount,setSpeaking:setSpeaking,
 startHandsFree:startHandsFree,stopHandsFree:stopHandsFree,handsFreeState:handsFreeState,
 get listening(){return S.listening},get mode(){return S.mode||null},CLOUD_NOTICE:CLOUD_TEXT,CONSENT_KEY:KEY}});
