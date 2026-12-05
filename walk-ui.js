'use strict';
// One foreground GPS watch for position display, goal detection and local walking record.
(()=>{
  const play=$('play'),nav=$('walkNav'),track=$('walkTrack'),status=$('playLocationStatus'),locate=$('playLocate');
  let watch=null,generation=0,manualPending=false,lastGameToken=null,session=newWalkSession(),owner=null,line=null,lastSave=0,dirty=false,failed=false,suspended=false,fixState="waiting";
  const active=()=>!!game&&!game.finished&&!play.hidden&&!document.hidden&&!suspended;
  const scroll=el=>{if(!el)return;if(mapExpanded)expandMap(false);el.scrollIntoView({block:'start',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});};
  function checkpoint(force=false){if(!owner||owner!==game||!dirty)return;if(!force&&Date.now()-lastSave<15000)return;dirty=false;lastSave=Date.now();void localQueue(owner);}
  function showTrack(){const r=owner?.walkRecord;$('walkLive').textContent=`歩行距離（推定）：${measuredDistance(r)}　／　移動時間：${walkMoving(r)}`;
    const running=watch!==null;
    const state=r?.limited?'limited':running?fixState:failed?'error':r?.enabled&&!active()?'paused':'off';
    const labels={waiting:['ON · GPS取得待ち','位置情報を取得しています。取得できるまでは距離を加算しません。'],good:['ON · 記録中','GPSで歩行距離と軌跡を記録しています。'],weak:['ON · 精度不足','GPSの精度が低い、または古い測位です。条件を満たすまで距離を加算しません。'],error:['OFF · 取得できません','位置情報の許可・通信状況を確認し、スイッチを押して再開してください。'],paused:['OFF · 一時中断','画面が非表示などのため中断中です。探索画面に戻ると再開します。'],limited:['OFF · 上限到達','歩行記録の上限に達しました。探索は続けられます。'],off:['OFF · 停止中','歩行距離と軌跡の記録は停止しています。']};
    const [label,help]=labels[state]||labels.off;
    track.setAttribute('aria-checked',String(running));track.dataset.state=state;track.disabled=!!r?.limited;
    for(const el of [$('walkTrackState'),$('walkTrackIndicator')]){if(el.textContent!==label)el.textContent=label;el.dataset.state=state;}
    if($('walkTrackHelp').textContent!==help)$('walkTrackHelp').textContent=help;
  }
  function draw(){if(!map||!window.L||!owner)return;const paths=owner.walkRecord.segments.filter(s=>s.length>1).map(s=>s.map(p=>[p.lat,p.lon]));if(line)line.setLatLngs(paths);else if(paths.length)line=L.polyline(paths,{color:'#387e58',weight:5,opacity:.85,interactive:false}).addTo(map);}
  function stop(notify=true){generation++;fixState="waiting";if(watch!==null){navigator.geolocation?.clearWatch(watch);watch=null;}manualPending=false;locate.disabled=false;if(owner?.walkRecord&&session.anchor){breakWalk(owner.walkRecord,session);dirty=true;}else session=newWalkSession();checkpoint(true);showTrack();if(notify&&active())status.textContent='歩行記録を停止しました。';}
  function position(p,center,fromWatch){if(!active()||owner!==game)return;const c=p.coords,pos={lat:c.latitude,lon:c.longitude,accuracy:c.accuracy,at:p.timestamp};if(!Number.isFinite(pos.lat)||!Number.isFinite(pos.lon)||!Number.isFinite(pos.accuracy)||pos.accuracy<0)return;
    if(map&&window.L){const point=[pos.lat,pos.lon];if(gamePositionMarker)gamePositionMarker.setLatLng(point);else gamePositionMarker=L.circleMarker(point,{radius:8,color:'#fff',weight:3,fillColor:'#2176e5',fillOpacity:1}).addTo(map);if(center)map.setView(point,Math.max(16,map.getZoom()),{animate:false});}
    if(fromWatch){fixState=validWalkPoint(pos)&&Math.abs(Date.now()-pos.at)<20000?"good":"weak";showTrack();}
    if(fromWatch&&validWalkPoint(pos)&&Math.abs(Date.now()-pos.at)<20000){if(addWalkPoint(owner.walkRecord,session,pos)){dirty=true;draw();showTrack();checkpoint();}if(owner.walkRecord.limited){owner.walkRecord.enabled=false;dirty=true;stop(false);status.textContent='歩行記録の上限に達しました。探索は続けられます。';return;}}
    observeGoalPosition(pos);const n=game.mode==='nearby'?unlockNearby(game,pos):0;status.textContent=`現在地を取得（精度 約${Math.round(pos.accuracy)}m）`+(pos.accuracy>35?'。精度不足の位置は歩行距離に含めません。':n?`。${n}件の謎を解放しました。`:'。');if(n)renderGame();
  }
  function start(){if(!active()||watch!==null||failed||!owner?.walkRecord.enabled||owner.walkRecord.limited)return;if(!navigator.geolocation){failed=true;status.textContent='位置情報を利用できません。';showTrack();return;}const token=gameToken,g=generation;const valid=()=>active()&&token===gameToken&&g===generation;status.textContent='歩行記録を開始しています…';fixState='waiting';try{watch=navigator.geolocation.watchPosition(p=>{if(valid())position(p,false,true);},()=>{if(!valid())return;failed=true;stop(false);status.textContent='歩行記録を停止しました。位置情報の許可・通信状況を確認して再開してください。';},{enableHighAccuracy:true,timeout:20000,maximumAge:3000});showTrack();}catch{failed=true;stop(false);status.textContent='歩行記録を開始できません。';}}
  function refresh(){const playing=!!game&&!game.finished&&!play.hidden;nav.hidden=!playing;document.body.classList.toggle('walk-active',playing);if(lastGameToken!==gameToken){stop(false);if(line&&map)map.removeLayer(line);line=null;owner=playing?game:null;session=newWalkSession();lastGameToken=gameToken;lastSave=0;dirty=false;failed=false;suspended=false;if(owner){ensureWalk(owner);dirty=true;checkpoint(true);draw();}}if(playing){$('walkNavCount').textContent=$('playProgress').textContent;$('walkNavClock').textContent=$('playClock').textContent.split('（')[0];}if(active())start();else if(watch!==null)stop(false);showTrack();}
  locate.onclick=()=>{if(!active()||manualPending)return;if(!navigator.geolocation){status.textContent='位置情報は利用できません。';return;}const token=gameToken,g=generation;manualPending=true;locate.disabled=true;status.textContent='現在地を取得中…';const valid=()=>active()&&token===gameToken&&g===generation;const finish=()=>{manualPending=false;locate.disabled=false;};try{navigator.geolocation.getCurrentPosition(p=>{if(!valid())return;finish();position(p,true,false);},()=>{if(!valid())return;finish();status.textContent='現在地を取得できません。位置情報の許可をご確認ください。';},{enableHighAccuracy:true,timeout:12000,maximumAge:0});}catch{finish();status.textContent='位置情報を利用できません。';}};
  track.onclick=()=>{if(!active()||!owner)return;const r=owner.walkRecord;if(r.limited)return;if(watch!==null){r.enabled=false;dirty=true;stop();}else{r.enabled=true;failed=false;dirty=true;checkpoint(true);start();}showTrack();};

  new MutationObserver(refresh).observe(play,{attributes:true,attributeFilter:['hidden']});
  const oldRender=renderGame;renderGame=function(){oldRender();refresh();};
  new MutationObserver(()=>{if(active())$('walkNavClock').textContent=$('playClock').textContent.split('（')[0];}).observe($('playClock'),{childList:true,characterData:true,subtree:true});
  document.addEventListener('visibilitychange',()=>{if(document.hidden){stop(false);if(!play.hidden)status.textContent='画面が非表示のため歩行記録を中断しました。';}refresh();});
  window.addEventListener('pagehide',()=>{suspended=true;stop(false);});window.addEventListener('pageshow',()=>{suspended=false;refresh();});
  window.walkRecorder={latest:()=>owner===game?session.latest:null,suspend:()=>{suspended=true;stop(false);},resume:()=>{suspended=false;refresh();}};refresh();
})();
