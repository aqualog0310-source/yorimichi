'use strict';
// v0.9.7.2: presentation only, existing route/game handlers stay authoritative.
(()=>{
 const setup=$('setup'),stages=[0,1,2].map(i=>$('setupStage'+i));
 const headings=['どこを歩こう。','どんな冒険にする？','準備は、できた。'];
 const intros=['歩き方と出発地点を選び、徒歩ルートまたは探索範囲を確認しよう。','好きな遊び方を選ぼう。細かい設定は必要なときだけ。','ルートを確認し、気になる発見を探してみよう。'];
 let step=0;
 function syncMode(){for(const b of $('setupModeCards').querySelectorAll('button')){const active=b.dataset.journey===$('journeyMode').value;b.setAttribute('aria-pressed',String(active));} }
 function update(){syncMode();$('setupNext0').disabled=!validRoute(route)||loopBusy||spotBusy||optionBusy;const review=$('setupReview');const a=points.start?.name||'未設定',b=journeyMode()==='free'?'ゴールなし':points.goal?.name||'未設定';const text=journeyModeLabel(journeyMode())+'　/　'+a+(journeyMode()==='free'?'':' → '+b);const distance=validRoute(route)?journeyRouteLabel(route):'ルート・探索範囲が未設定';review.replaceChildren(gameText('strong',text),gameText('small',distance,'muted'));}
 const originalMove=moveMapToCompare;
 function positionMap(on=routeOptions.length>0){if(setup.hidden)return;const frame=$('mapFrame');if(step===0){originalMove(false);$('jumpCompare').hidden=true;}else if(step===2){if(on&&!$('routeOptionsPanel').hidden){originalMove(true);$('jumpCompare').hidden=true;}else{const dest=$('setupReviewMap');if(frame.parentElement!==dest)dest.append(frame);$('jumpCompare').hidden=true;}}}
 moveMapToCompare=function(on){if(setup.hidden){return originalMove(on);}positionMap(on);};
 function show(i,{scroll=true}={}){step=i;for(const [j,st] of stages.entries())st.hidden=j!==i;$('setupTitle').textContent=headings[i];$('setupIntro').textContent=intros[i];$('setupStepNumber').textContent='STEP 0'+(i+1)+' / 03';$('setupBack').textContent=i===0?'‹ ホーム':'‹ 戻る';$('setupBack').setAttribute('aria-label',i===0?'ホームへ戻る':'前の手順へ');setup.querySelectorAll('.setup-progress span').forEach((x,j)=>{x.classList.toggle('complete',j<=i);});if(!setup.hidden){if(mapExpanded)expandMap(false);positionMap();if(map&&i!==1)requestAnimationFrame(()=>{if(setup.hidden||step!==i)return;map.invalidateSize({pan:false});if(routeLayer)fitRoute();else fitPoints();});if(scroll)window.scrollTo(0,0);}update();}
 for(const b of $('setupModeCards').querySelectorAll('button'))b.addEventListener('click',()=>{const m=$('journeyMode');if(m.value!==b.dataset.journey){m.value=b.dataset.journey;m.dispatchEvent(new Event('change',{bubbles:true}));}update();});
 $('setupBack').onclick=()=>{if(step>0)show(step-1);else screen('home');};
 $('setupNext0').onclick=()=>{if(validRoute(route)&&!loopBusy&&!spotBusy&&!optionBusy)show(1);};
 $('setupNext1').onclick=()=>{if(!validRoute(route)){show(0);return;}if(journeyMode()==='destination'&&$('routeMode').value==='distance'&&!$('targetKm').checkValidity()){$('setupAdvanced').open=true;$('targetKm').reportValidity();return;}show(2);};
 $('editWalkDistance').onclick=()=>{show(1);$('setupAdvanced').open=true;$('targetKm').focus({preventScroll:true});$('walkDistanceSettings').scrollIntoView({block:'center',behavior:'smooth'});};
 $('jumpCompare').onclick=()=>show(2);
 // Hooks after the original app updates state, including async route/spot requests.
 const previousUpdate=updateButtons;updateButtons=function(){previousUpdate();update();};
 const previousChoose=chooseRoute;chooseRoute=function(...args){const ret=previousChoose(...args);update();return ret;};
 const previousScreen=screen;screen=function(name){const fromSummary=!$('summary').hidden;const wasSetup=!setup.hidden;previousScreen(name);if(name==='setup')show(fromSummary?2:wasSetup?step:0,{scroll:false});};
 setup.addEventListener('change',update);new MutationObserver(()=>{if(!setup.hidden&&step===2)positionMap();update();}).observe($('routeOptionsPanel'),{attributes:true,attributeFilter:['hidden']});
 show(0,{scroll:false});
})();
