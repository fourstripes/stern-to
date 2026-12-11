import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameHarness } from './helpers/game-harness.mjs';

function fixture(t,options={}){
  const h=createGameHarness(options);t.after(()=>h.close());
  assert.equal(h.readyCount,1);assert.deepEqual(h.errors,[]);
  return h;
}
const play=h=>h.click('go');
const settleCounter=async h=>{await h.flush();await new Promise(resolve=>setImmediate(resolve));};

test('keyboard engine slider changes its own engine without triggering starboard shortcuts',t=>{
  const h=fixture(t);play(h);
  const port=h.element('lvP').querySelector('.track');
  h.key('keydown','ArrowUp',{target:port});
  assert.equal(h.read('S.lever[0]'),.05);assert.equal(h.read('S.lever[1]'),0);
  h.key('keydown','End',{target:port});assert.equal(h.read('S.lever[0]'),1);
  h.frame();assert.equal(port.getAttribute('aria-valuenow'),'100');
});

test('native rudder input updates simulation steering and its accessible value',t=>{
  const h=fixture(t);play(h);h.element('rud').value='12';
  h.element('rud').dispatchEvent(new h.window.Event('input',{bubbles:true}));h.frame();
  assert.equal(h.read('S.rud'),12);assert.equal(h.element('rud').getAttribute('aria-valuetext'),'12 degrees starboard');
});

test('Gow-zilla’s helm grants 45 degrees of travel by range input and drag', t => {
  const h = fixture(t);
  h.run("setShip('gow')");
  play(h);
  const rudder = h.element('rud');
  assert.equal(rudder.min, '-45');
  assert.equal(rudder.max, '45');
  rudder.value = 45;
  rudder.dispatchEvent(new h.window.Event('input', {bubbles: true}));
  h.frame();
  assert.equal(h.read('S.rud'), 45);
  assert.equal(rudder.getAttribute('aria-valuetext'), '45 degrees starboard');

  h.pointer('#rudRow .helm-grip', 'pointerdown', {clientX: 640});
  h.pointer('rudRow', 'pointermove', {clientX: 0});
  h.pointer('rudRow', 'pointerup', {clientX: 0});
  assert.equal(h.read('S.rud'), -45);

  h.run("setShip('super')");
  assert.equal(rudder.min, '-35');
  assert.equal(rudder.max, '35');
});

test('bow thruster latches after drag and temporary keyboard orders restore it',t=>{
  const h=fixture(t);play(h);
  const bow=h.element('bowThr'),grip='#bowThrRow .helm-grip',x=bow.getBoundingClientRect().left+134;
  h.pointer(grip,'pointerdown',{clientX:x});
  assert.equal(h.read('S.thr'),0);
  h.pointer('bowThrRow','pointermove',{clientX:x+24.48});
  h.pointer('bowThrRow','pointerup',{clientX:x+24.48});
  h.frame();
  assert.equal(h.read('S.thr'),.24);assert.equal(h.element('bowThrPct').textContent,'24%');
  assert.equal(h.element('bowThrRow').dataset.side,'starboard');assert.equal(bow.getAttribute('aria-valuetext'),'24 percent starboard');
  h.key('keydown','a',{target:'gl'});h.key('keydown','d',{target:'gl'});assert.equal(h.read('S.thr'),1);
  h.key('keyup','d',{target:'gl'});assert.equal(h.read('S.thr'),-1);
  h.key('keyup','a',{target:'gl'});assert.equal(h.read('S.thr'),.24);
});

test('Gow-zilla has independent thrusters and reset returns both to neutral',t=>{
  const h=fixture(t);
  assert.equal(h.element('sternThrRow').hidden,true);
  h.run("setShip('gow')");play(h);h.frame();
  assert.equal(h.element('sternThrRow').hidden,false);assert.equal(h.element('sternThr').disabled,false);
  for(const [id,value] of [['bowThr',4],['sternThr',-24]]){
    const input=h.element(id);input.value=value;input.dispatchEvent(new h.window.Event('input',{bubbles:true}));
  }
  h.frame();
  assert.deepEqual(h.read('[S.thr,S.sternThr]'),[.04,-.24]);
  assert.equal(h.element('bowThrPct').textContent,'4%');assert.equal(h.element('sternThrPct').textContent,'24%');
  assert.equal(h.element('sternThrRow').dataset.side,'port');
  h.key('keydown','r',{target:'gl'});h.frame();
  assert.deepEqual(h.read('[S.thr,S.sternThr]'),[0,0]);
  assert.equal(h.element('sternThrPct').textContent,'0%');
});

test('keyboard and pointer holds coexist; blur clears momentary inputs while preserving latched throttle',t=>{
  const h=fixture(t);play(h);h.run('S.lever[1]=.6');
  const bow=h.element('bowThr');bow.value=4;bow.dispatchEvent(new h.window.Event('input',{bubbles:true}));
  h.key('keydown','a',{target:'gl'});assert.equal(h.read('S.thr'),-1);
  h.pointer(h.element('lvP').querySelector('[data-d="1"]'),'pointerdown',{pointerId:3});assert.equal(h.read('S.lever[0]'),.02);
  h.window.dispatchEvent(new h.window.Event('blur'));
  assert.equal(h.read('S.thr'),.04);assert.equal(h.read('S.lever[0]'),0);assert.equal(h.read('S.lever[1]'),.6);
});

test('a throttle grip reaches each end of its housing and disables the covered bump',t=>{
  const h=fixture(t);play(h);
  const engine=h.element('lvP'),track=engine.querySelector('.track'),ahead=engine.querySelector('[data-d="1"]'),astern=engine.querySelector('[data-d="-1"]');
  h.key('keydown','End',{target:track});h.frame();
  assert.equal(engine.querySelector('.knob').style.top,'13px');assert.equal(ahead.disabled,true);assert.equal(astern.disabled,false);
  h.pointer(ahead,'pointerdown');assert.equal(h.read('S.lever[0]'),1);
  h.pointer('#lvP .knob','pointerdown',{pointerId:2,clientY:220});
  h.pointer(engine,'pointermove',{pointerId:2,clientY:304});
  h.pointer(engine,'pointerup',{pointerId:2,clientY:304});h.frame();
  assert.equal(h.read('S.lever[0]'),-1);assert.equal(engine.querySelector('.knob').style.top,'97px');
  assert.equal(ahead.disabled,false);assert.equal(astern.disabled,true);
  assert.equal(track.getAttribute('aria-valuenow'),'-100');
});

test('empty tracks and single stationary grip taps leave all five sliders unchanged',t=>{
  const h=fixture(t);h.run("setShip('gow')");play(h);h.frame();
  h.run('S.lever=[.4,-.6];S.thrSet=.2;S.sternThr=.3;setRud(14);applyHeldInputs()');
  const controls=[['#lvP .track','#lvP .knob'],['#lvS .track','#lvS .knob'],...['bowThrRow','sternThrRow','rudRow'].map(row=>[`#${row}`,`#${row} .helm-grip`])];
  for(const [track,grip] of controls){
    h.pointer(track,'pointerdown',{clientX:100,clientY:100});
    h.pointer(track,'pointermove',{clientX:200,clientY:200});
    h.pointer(track,'pointerup',{clientX:200,clientY:200});
    h.pointer(grip,'pointerdown',{clientX:140,clientY:140});
    h.pointer(grip,'pointerup',{clientX:140,clientY:140});
  }
  assert.deepEqual(h.read('[...S.lever,S.thr,S.sternThr,S.rud]'),[.4,-.6,.2,.3,14]);
});

test('double-tapping a helm slider centres its order and respects Sync and held overrides',t=>{
  const h=fixture(t);h.run("setShip('gow')");play(h);h.frame();
  const tap=(target,release=target,pointerType='touch')=>{
    const point={clientX:160,clientY:180,pointerType};
    h.pointer(target,'pointerdown',point);h.pointer(release,'pointerup',point);
  };
  const port='#lvP .knob';
  h.run('S.lever=[.4,-.6];S.sternThr=.3;setRud(14)');
  tap(port,'lvP','mouse');tap(port,'lvP','mouse');
  assert.deepEqual(h.read('S.lever'),[0,-.6]);
  h.click('syncBtn');
  tap(port,'lvP');tap(port,'lvP');
  assert.deepEqual(h.read('S.lever'),[0,0]);

  h.key('keydown','d',{target:'gl'});
  tap('#bowThrRow .helm-grip');tap('#bowThrRow .helm-grip');
  assert.deepEqual(h.read('[S.thrSet,S.thr,S.sternThr,S.rud]'),[0,1,.3,14]);
  h.key('keyup','d',{target:'gl'});
  assert.equal(h.read('S.thr'),0);
  tap('#sternThrRow .helm-grip');tap('#sternThrRow .helm-grip');
  assert.deepEqual(h.read('[S.sternThr,S.rud]'),[0,14]);
  tap('#rudRow .helm-grip');tap('#rudRow .helm-grip');
  assert.equal(h.read('S.rud'),0);
});

test('a drag or cancelled tap cannot complete a slider reset',t=>{
  const h=fixture(t);play(h);
  const down=clientX=>h.pointer('#bowThrRow .helm-grip','pointerdown',{clientX});
  const up=clientX=>h.pointer('bowThrRow','pointerup',{clientX});
  const move=clientX=>h.pointer('bowThrRow','pointermove',{clientX});
  const value=()=>h.read('S.thrSet');
  down(175);move(200);up(200);
  down(200);up(200);
  assert.notEqual(value(),0);
  const before=value();
  down(200);move(203);up(203);
  assert.ok(value()>before,'A small real drag immediately after a tap still changes the setting');
  down(200);up(200);
  down(200);h.pointer('bowThrRow','pointercancel',{clientX:200});
  down(200);up(200);
  assert.notEqual(value(),0);
  h.click('pauseBtn');h.click('pauseBtn');
  down(200);up(200);
  assert.notEqual(value(),0);
  down(200);up(200);
  assert.equal(value(),0);
});

test('Help Enter preserves the Back button action without starting gameplay',t=>{
  const h=fixture(t);h.click('helpBtn');
  const event=h.key('keydown','Enter',{target:'helpClose'});
  assert.equal(event.defaultPrevented,false);assert.equal(h.read('state'),'menu');assert.equal(h.element('menu').hidden,true);
  // jsdom dispatches keyboard events but does not synthesise native button activation.
  h.click('helpClose');assert.equal(h.element('help').hidden,true);assert.equal(h.document.activeElement,h.element('helpBtn'));
});

test('modal focus wraps within Help and Escape closes Help before resuming',t=>{
  const h=fixture(t);play(h);h.click('menuBtn');h.click('helpBtn');
  assert.equal(h.element('dock').inert,true);assert.equal(h.element('menu').inert,true);
  h.element('helpClose').focus();h.key('keydown','Tab',{target:'helpClose'});assert.equal(h.document.activeElement,h.element('minBtn'));
  h.key('keydown','Escape',{target:'minBtn'});assert.equal(h.element('help').hidden,true);assert.equal(h.read('state'),'menu');
});

test('starting from a paused menu resets Pause state and closes both modals',t=>{
  const h=fixture(t);play(h);h.click('pauseBtn');h.click('menuBtn');play(h);
  assert.equal(h.read('hold'),false);assert.equal(h.element('pauseBtn').textContent,'Pause');assert.equal(h.element('pauseBtn').getAttribute('aria-pressed'),'false');
  assert.equal(h.element('menu').hidden,true);assert.equal(h.element('help').hidden,true);assert.equal(h.element('dock').inert,false);
});

test('repeated camera and restart keys do not retrigger one-shot actions',t=>{
  const h=fixture(t);play(h);h.key('keydown','t',{target:'gl'});h.key('keydown','t',{target:'gl',repeat:true});assert.equal(h.read('topDown'),true);
  h.run('S.t=37');h.key('keydown','r',{target:'gl',repeat:true});assert.equal(h.read('S.t'),37);
});

test('Explore keeps the yacht in a close quarter view without zooming out toward a distant berth', t=>{
  const h=fixture(t,{width:390,height:844});
  const standOffInLengths=[];
  for(const ship of ['super','ls','standard102','gow','luminance']){
    h.run(`setShip('${ship}')`);h.click('exploreMode');play(h);h.frame();
    assert.equal(h.read('chase'),true);
    assert.equal(h.read('exploreViewBounds.corners.length'),8);
    const [near,far,heading]=h.read(`(() => {
      const measure=distance=>{
        slip.x=S.x+distance;slip.y=S.y;
        snapYachtCamera=true;drawFrame(last+16);
        return camD/LEN;
      };
      const near=measure(80),far=measure(640);
      return [near,far,Math.atan2(-Math.cos(RP),-Math.sin(RP))-yawE];
    })()`);
    assert.ok(near>1.15&&near<3.6, `${ship} fits at ${near.toFixed(2)} boat lengths`);
    assert.ok(Math.abs(near-far)<1e-8);
    assert.ok(heading>.32&&heading<.46);
    standOffInLengths.push(near);
    h.click('menuBtn');
  }
  assert.ok(standOffInLengths[2]<standOffInLengths[0]*.90,'the 102 m fills visibly more of the frame');
});

test('the View panel prioritises forward and aft wing presets and restores docking while paused',t=>{
  const h=fixture(t,{width:390,height:844});
  h.run("setShip('gow')");
  play(h);
  h.run('pitch=.33;zoomMul=2;rotv=.4;camOff.x=7;camOff.y=-4');
  h.click('pauseBtn');
  const docking=h.read('[pitch,zoomMul,rotv,topDown,chase,camOff.x,camOff.y]');
  const time=h.read('S.t');
  assert.equal(h.element('viewBody').hidden,true);
  h.click('viewT');
  assert.equal(h.element('viewT').getAttribute('aria-expanded'),'true');
  assert.equal(h.element('viewBody').hidden,false);
  const buttons=[...h.element('viewBody').querySelectorAll('[data-view]')];
  assert.deepEqual(buttons.map(b=>+b.dataset.view),[2,7,5,3,8,6,0,1,4]);
  assert.ok(buttons.every(b=>!b.textContent.trim()&&b.title===b.getAttribute('aria-label')));
  const view=mode=>{h.click(`[data-view="${mode}"]`);h.frame();
    assert.equal(h.element('viewBody').hidden,false);
    assert.deepEqual([...h.element('viewBody').querySelectorAll('[data-view][aria-pressed="true"]')].map(b=>+b.dataset.view),[mode]);};
  view(1);
  assert.equal(h.read('yachtCamera.mode'),1);
  assert.ok(h.read('Math.abs(camD-yachtViewDistance(yachtCamera,yawE+RP,pitchE))<1e-6'));

  const direction=()=>h.read(`(() => {
    const ray=camera.getWorldDirection(new T3.Vector3());
    return {forward:ray.x*Math.cos(RP)+ray.z*Math.sin(RP),
      lateral:-ray.x*Math.sin(RP)+ray.z*Math.cos(RP),
      hud:-ray.x*Math.sin(yawE)-ray.z*Math.cos(yawE),
      across:yachtCamera.wing?.across??yachtCamera.bridge.across};
  })()`);
  view(4);
  const bridgeFov=h.read('camera.fov');
  for(const [forward,backward,side,label] of [[2,5,-1,'Port'],[3,6,1,'Starboard']]){
    view(forward);
    assert.equal(h.element('yachtViewStatus').textContent,label+' wing forward');
    assert.ok(direction().forward>.9,'the forward button looks ahead');
    if(side===-1)assert.ok(h.read('camera.fov')>bridgeFov+12,'the wing opens up on phones');
    assert.equal(Math.sign(direction().across),side);
    const eye=h.read('camera.position.toArray()');
    h.run('zoomMul=1.25;pitch=.35;');
    view(backward);
    assert.equal(h.element('yachtViewStatus').textContent,label+' wing aft');
    const aft=direction();
    assert.ok(aft.forward<-.9,'the aft button looks astern');
    assert.ok(aft.hud>.9,'navigation shares the camera bearing');
    assert.equal(Math.sign(aft.across),side);
    assert.deepEqual(h.read('camera.position.toArray()'),eye);
    assert.deepEqual(h.read('[zoomMul,pitch]'),[1.25,.35]);
    h.pointer('gl','pointerdown',{clientX:195,clientY:160});
    h.pointer('gl','pointermove',{clientX:195+side*175,clientY:160});h.frame();
    assert.ok(direction().lateral*side>.9,'the view passes through abeam on the selected side');
    h.pointer('gl','pointermove',{clientX:195+side*400,clientY:160});h.frame();
    h.pointer('gl','pointerup',{clientX:195+side*400,clientY:160});
    const ahead=direction();
    assert.ok(ahead.forward>.9 && Math.abs(ahead.lateral)<1e-8,'the outboard sweep reaches straight ahead');
    assert.deepEqual(h.read('camera.position.toArray()'),eye,'turning cannot send the eye through the boat');
    view(backward);
    assert.ok(direction().forward<-.9,'tapping the selected preset centres it after a drag');
  }

  view(4);
  assert.equal(h.element('yachtViewStatus').textContent,'Bridge view');
  assert.ok(direction().forward>.9);
  assert.equal(direction().across,0);
  view(0);
  assert.equal(h.element('yachtViewStatus').textContent,'Docking overview');
  assert.deepEqual(h.read('[pitch,zoomMul,rotv,topDown,chase,camOff.x,camOff.y]'),docking);
  assert.equal(h.read('S.t'),time);
  h.click('anchorsT');
  assert.equal(h.element('viewBody').hidden,true);
  assert.equal(h.element('anchorBody').hidden,false);
  assert.deepEqual(h.errors,[]);
});

test('a wing split shows opposite headings from the same eye, with separate viewports and drag',t=>{
  for(const [width,height] of [[390,844],[1440,900]]){
    const h=fixture(t,{width,height});play(h);h.click('pauseBtn');
    const guide=h.element('wingSplitGuide');
    h.click('viewT');h.click(width<600?'viewPortSplit':'viewStarboardSplit');h.frame();
    const layout=h.read('wingSplitLayout()'),{stacked,at}=layout;
    assert.equal(guide.hidden,false);
    assert.equal(guide.dataset.layout,stacked?'stacked':'side-by-side');
    assert.equal(guide.style.getPropertyValue('--wing-split'),at+'px');
    const passes=h.renderer.splitPasses;
    assert.equal(passes.length,2);
    assert.deepEqual(passes.map(p=>Array.from(p.viewport)),[layout.forward,layout.aft]);
    for(const pass of passes)assert.deepEqual(pass.viewport,pass.scissor);
    const [front,aft]=passes.map(p=>p.camera);
    assert.deepEqual(front.position.toArray(),aft.position.toArray());
    const ray=name=>h.read(`${name}.getWorldDirection(new T3.Vector3()).toArray()`);
    const ahead=h.read('[Math.cos(RP),0,Math.sin(RP)]');
    const along=direction=>direction.reduce((sum,component,i)=>sum+component*ahead[i],0);
    assert.ok(along(ray('camera'))>.9);
    assert.ok(along(ray('wingAftCamera'))<-.9);
    const [x,y]=stacked?[120,31+at+32]:[at+32,180];
    const movedX=x+(width<600?-1:1)*120;
    h.pointer('gl','pointerdown',{clientX:x,clientY:y});
    h.pointer('gl','pointermove',{clientX:movedX,clientY:y});h.frame();
    h.pointer('gl','pointerup',{clientX:movedX,clientY:y});
    assert.ok(along(ray('camera'))>.9,'dragging the aft pane keeps the forward view in place');
    assert.ok(Math.abs(along(ray('wingAftCamera')))<.65,'the aft pane can look abeam');
    h.click('[data-view="0"]');h.frame();
    assert.equal(guide.hidden,true);
    assert.equal(h.renderer.scissorTest,false);
    assert.deepEqual(h.renderer.viewport,[0,0,width,height-31]);
    assert.deepEqual(h.errors,[]);
  }
});

test('keyboard restart keeps the selected mission stop and resets the run',t=>{
  const h=fixture(t);h.run('pick(3)');h.click('#mStart [data-k="2"]');play(h);
  const initial=h.read('[S.stage,S.x,S.y,S.psi]');
  assert.equal(initial[0],2);
  h.run('S.stage=3;S.x+=80;S.y-=50;S.t=37;S.damage=25');
  h.key('keydown','r',{target:'gl'});
  assert.deepEqual(h.read('[S.stage,S.x,S.y,S.psi]'),initial);
  assert.equal(h.read('S.t'),0);assert.equal(h.read('S.damage'),0);
  h.frame(5);
  assert.deepEqual(h.read('[RX,RY,RP]'),initial.slice(1));
  assert.deepEqual(h.errors,[]);
});

test('cleared held controls require a fresh press before they can resume',t=>{
  const h=fixture(t);play(h);h.key('keydown','w',{target:'gl'});h.key('keydown','a',{target:'gl'});h.run('releaseControls()');
  h.key('keydown','w',{target:'gl',repeat:true});h.key('keydown','a',{target:'gl',repeat:true});h.run('heldKeys(.1)');
  assert.equal(h.read('S.lever[0]'),0);assert.equal(h.read('S.thr'),0);
});

test('mooring panels open only on request, stay exclusive, and fold on restart',t=>{
  const h=fixture(t,{width:390,height:844});
  const panels={anchors:'anchorBody',lines:'lnBody',fenders:'fenderBody'};
  const expectOpen=section=>{for(const [name,id] of Object.entries(panels)){assert.equal(h.element(id).hidden,name!==section);assert.equal(h.element(name+'T').getAttribute('aria-expanded'),String(name===section));assert.equal(h.element(name+'T').getAttribute('aria-controls'),id);}};
  expectOpen(null);play(h);expectOpen(null);
  h.run('S.x=slip.x;S.y=slip.y');h.frame();expectOpen(null);
  h.run('S.x=slip.x+300;S.y=slip.y+300');h.frame();expectOpen(null);
  for(const section of ['anchors','lines','fenders']){h.click(section+'T');expectOpen(section);}
  h.click('fendersT');expectOpen(null);
  h.click('linesT');h.key('keydown','r',{target:'gl'});expectOpen(null);
});

test('preview origins and nonproduction paths never touch the public play counter',t=>{
  const h=fixture(t,{url:'https://preview.example/stern-to/'});play(h);assert.equal(h.fetchCalls.length,0);
  const other=fixture(t,{url:'https://fourstripes.github.io/stern-to/preview/'});play(other);assert.equal(other.fetchCalls.length,0);
});

test('separate public browsers share one exact total and menu refresh observes other players',async t=>{
  let total=11990;
  const backend=async url=>{if(url.includes('/hit/'))total++;const value=total;return{ok:true,json:async()=>({value})};};
  const first=fixture(t,{url:'https://fourstripes.github.io/stern-to/',fetch:backend});
  const second=fixture(t,{url:'https://fourstripes.github.io/stern-to/index.html',fetch:backend});
  await settleCounter(first);await settleCounter(second);assert.equal(first.element('playsN').textContent,'11,990');assert.equal(second.element('playsN').textContent,'11,990');
  play(first);play(second);await settleCounter(first);await settleCounter(second);assert.equal(total,11992);
  first.frame(5100);first.click('menuBtn');await settleCounter(first);
  assert.equal(first.element('playsN').textContent,'11,992');assert.equal(second.element('playsN').textContent,'11,992');
  assert.match(first.element('plays').textContent,/Total games played/);assert.match(first.element(first.element('plays').getAttribute('aria-describedby')).textContent,/all players/);
  for(const h of [first,second])for(const [url,options] of h.fetchCalls){assert.match(url,/\/sternto-dock-sim\/plays$/);assert.equal(options.credentials,'omit');assert.equal(options.referrerPolicy,'no-referrer');assert.equal(options.cache,'no-store');}
});

test('new games, keyboard restarts and retries count; resume, help and voyage legs do not',async t=>{
  let total=10;
  const h=fixture(t,{url:'https://fourstripes.github.io/stern-to/',fetch:async url=>{if(url.includes('/hit/'))total++;return{ok:true,json:async()=>({value:total})};}});
  const hits=()=>h.fetchCalls.filter(([url])=>url.includes('/hit/')).length;
  await settleCounter(h);assert.equal(hits(),0);play(h);assert.equal(hits(),1);
  h.click('pauseBtn');h.click('pauseBtn');h.click('menuBtn');h.click('helpBtn');h.click('helpClose');h.click('resume');assert.equal(hits(),1);
  h.key('keydown','r',{target:'gl'});h.key('keydown','r',{target:'gl',repeat:true});assert.equal(hits(),2);
  h.run('finish(false)');h.click('rRetry');assert.equal(hits(),3);
  h.run('startDepart(true);passage();advancePassage(1)');assert.equal(hits(),3);
  h.click('menuBtn');play(h);await settleCounter(h);assert.equal(hits(),4);assert.equal(h.element('playsN').textContent,'14');
});

test('a start that fails during setup never increments the shared total',t=>{
  const h=fixture(t,{url:'https://fourstripes.github.io/stern-to/'});
  h.run('const originalReset=reset;reset=()=>{throw new Error("Setup failed");};try{start();}catch{}finally{reset=originalReset;}');
  assert.equal(h.fetchCalls.filter(([url])=>url.includes('/hit/')).length,0);
});

test('menu total reads deduplicate in flight and observe the read cooldown',async t=>{
  const pending=[];
  const h=fixture(t,{url:'https://fourstripes.github.io/stern-to/',fetch:()=>new Promise(resolve=>pending.push(resolve))});
  h.click('menuBtn');h.run('plays("get");plays("get")');assert.equal(h.fetchCalls.length,1);
  pending.shift()({ok:true,json:async()=>({value:500})});await settleCounter(h);
  h.click('menuBtn');assert.equal(h.fetchCalls.length,1);
  h.frame(5100);h.click('menuBtn');h.click('menuBtn');assert.equal(h.fetchCalls.length,2);
  pending.shift()({ok:true,json:async()=>({value:503})});await settleCounter(h);assert.equal(h.element('playsN').textContent,'503');
});

test('out-of-order reads and start responses cannot replace a newer shared total',async t=>{
  const pending=[];
  const h=fixture(t,{url:'https://fourstripes.github.io/stern-to/',fetch:()=>new Promise(resolve=>pending.push(resolve))});
  play(h);h.run('start()');assert.equal(h.fetchCalls.length,3);
  pending[2]({ok:true,json:async()=>({value:22})});await settleCounter(h);assert.equal(h.element('playsN').textContent,'22');
  pending[1]({ok:true,json:async()=>({value:21})});pending[0]({ok:true,json:async()=>({value:20})});await settleCounter(h);assert.equal(h.element('playsN').textContent,'22');
});

test('failed or malformed counter reads retry once, then show Unavailable without inventing a total',async t=>{
  for(const fetch of [async()=>({ok:false,status:503}),async()=>({ok:true,json:async()=>({value:'not a count'})}),async()=>{throw new Error('Network unavailable');}]){
    const h=fixture(t,{url:'https://fourstripes.github.io/stern-to/',fetch});await settleCounter(h);
    assert.equal(h.element('playsState').textContent,'Retrying…');assert.equal(h.element('playsRetry').hidden,true);
    h.frame(3000);await settleCounter(h);
    assert.equal(h.element('plays').hidden,false);assert.equal(h.element('playsN').textContent,'Unavailable');
    assert.equal(h.element('playsRetry').hidden,false);assert.equal(h.fetchCalls.length,2);
    play(h);await settleCounter(h);assert.equal(h.read('state'),'play');assert.equal(h.element('playsN').textContent,'Unavailable');assert.equal(h.fetchCalls.filter(([url])=>url.includes('/hit/')).length,1);assert.deepEqual(h.errors,[]);
    h.frame(40000);await settleCounter(h);assert.equal(h.fetchCalls.length,3,'failed reads have one bounded retry; failed hits have none');
  }
});

test('a failed increment preserves the last confirmed total and is never retried automatically',async t=>{
  const h=fixture(t,{url:'https://fourstripes.github.io/stern-to/',fetch:async url=>{if(url.includes('/hit/'))throw new Error('Response lost');return{ok:true,json:async()=>({value:321})};}});
  await settleCounter(h);play(h);await settleCounter(h);h.frame(15100);await settleCounter(h);
  assert.equal(h.element('playsN').textContent,'321');assert.equal(h.fetchCalls.filter(([url])=>url.includes('/hit/')).length,1);assert.deepEqual(h.errors,[]);
  assert.equal(h.element('playsState').textContent,'Last known');assert.equal(h.element('playsRetry').hidden,false);
});

test('a slow counter read can succeed after fifteen seconds without blocking play',async t=>{
  let resolveRead;
  const h=fixture(t,{url:'https://fourstripes.github.io/stern-to/',fetch:url=>url.includes('/get/')?new Promise(resolve=>resolveRead=resolve):Promise.resolve({ok:true,json:async()=>({value:5})})});
  h.frame(20000);assert.equal(h.fetchCalls[0][1].signal.aborted,false);assert.equal(h.element('playsN').textContent,'Loading…');
  resolveRead({ok:true,json:async()=>({value:4})});await settleCounter(h);
  assert.equal(h.element('playsN').textContent,'4');assert.equal(h.element('playsState').hidden,true);assert.equal(h.element('playsRetry').hidden,true);
  play(h);await settleCounter(h);assert.equal(h.read('state'),'play');assert.equal(h.element('playsN').textContent,'5');assert.deepEqual(h.errors,[]);
});

test('counter retry keeps duplicate reads coalesced and stops after recovery',async t=>{
  let reads=0;
  const h=fixture(t,{url:'https://fourstripes.github.io/stern-to/',fetch:async()=>++reads===1?{ok:false,status:503}:{ok:true,json:async()=>({value:45})}});
  await settleCounter(h);h.click('menuBtn');h.click('playsRetry');h.run('plays("get");plays("get",true)');
  h.frame(2999);await settleCounter(h);assert.equal(reads,1);
  h.frame(1);await settleCounter(h);assert.equal(reads,2);assert.equal(h.element('playsN').textContent,'45');
  assert.equal(h.element('playsState').hidden,true);assert.equal(h.element('playsRetry').hidden,true);
  h.frame(40000);await settleCounter(h);assert.equal(reads,2);assert.deepEqual(h.errors,[]);
});

test('explicit Retry recovers a failed total with a read and never adds a game',async t=>{
  let online=false;
  const h=fixture(t,{url:'https://fourstripes.github.io/stern-to/',fetch:async()=>online?{ok:true,json:async()=>({value:48})}:{ok:false,status:503}});
  await settleCounter(h);h.frame(3000);await settleCounter(h);assert.equal(h.element('playsRetry').hidden,false);
  online=true;h.click('playsRetry');await settleCounter(h);
  assert.equal(h.element('playsN').textContent,'48');assert.equal(h.element('playsRetry').hidden,true);
  assert.equal(h.fetchCalls.length,3);assert.equal(h.fetchCalls.filter(([url])=>url.includes('/hit/')).length,0);assert.deepEqual(h.errors,[]);
});

test('online recovery refreshes the visible menu without reading in active play or previews',async t=>{
  let online=false;
  const h=fixture(t,{url:'https://fourstripes.github.io/stern-to/',fetch:async()=>online?{ok:true,json:async()=>({value:50})}:{ok:false,status:503}});
  await settleCounter(h);h.frame(3000);await settleCounter(h);online=true;
  h.window.dispatchEvent(new h.window.Event('online'));await settleCounter(h);assert.equal(h.element('playsN').textContent,'50');
  play(h);await settleCounter(h);const calls=h.fetchCalls.length;h.window.dispatchEvent(new h.window.Event('online'));await settleCounter(h);assert.equal(h.fetchCalls.length,calls);
  const preview=fixture(t);preview.window.dispatchEvent(new preview.window.Event('online'));await settleCounter(preview);assert.equal(preview.fetchCalls.length,0);
});

test('a newer success supersedes an older failed read and cancels its pending retry',async t=>{
  const pending=[];
  const h=fixture(t,{url:'https://fourstripes.github.io/stern-to/',fetch:()=>new Promise(resolve=>pending.push(resolve))});
  pending[0]({ok:false,status:503});await settleCounter(h);assert.equal(h.element('playsState').textContent,'Retrying…');
  play(h);pending[1]({ok:true,json:async()=>({value:52})});await settleCounter(h);
  h.frame(3000);await settleCounter(h);assert.equal(h.fetchCalls.length,2);assert.equal(h.element('playsN').textContent,'52');assert.equal(h.element('playsState').hidden,true);assert.equal(h.element('playsRetry').hidden,true);
  h.run('start();start()');pending[3]({ok:true,json:async()=>({value:54})});await settleCounter(h);
  pending[2]({ok:false,status:503});await settleCounter(h);assert.equal(h.element('playsN').textContent,'54');assert.equal(h.element('playsState').hidden,true);assert.equal(h.element('playsRetry').hidden,true);assert.deepEqual(h.errors,[]);
});

test('public counter bounds two unresponsive read attempts without affecting the game',async t=>{
  const h=fixture(t,{url:'https://fourstripes.github.io/stern-to/',fetch:(_url,{signal})=>new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>reject(new Error('Aborted'))))});
  h.frame(29900);assert.equal(h.fetchCalls[0][1].signal.aborted,false);
  h.frame(200);await settleCounter(h);assert.equal(h.fetchCalls[0][1].signal.aborted,true);assert.equal(h.element('playsState').textContent,'Retrying…');
  h.frame(3000);await settleCounter(h);assert.equal(h.fetchCalls.length,2);assert.equal(h.fetchCalls[1][1].signal.aborted,false);
  h.frame(30001);await settleCounter(h);assert.equal(h.fetchCalls[1][1].signal.aborted,true);assert.deepEqual(h.errors,[]);assert.equal(h.read('state'),'menu');
  assert.equal(h.element('plays').hidden,false);assert.equal(h.element('playsN').textContent,'Unavailable');
  assert.equal(h.element('playsRetry').hidden,false);h.frame(40000);await settleCounter(h);assert.equal(h.fetchCalls.length,2);
});

test('wake lock is deduplicated and released on pause',async t=>{
  const h=fixture(t);let requests=0,releases=0;
  Object.defineProperty(h.window.navigator,'wakeLock',{configurable:true,value:{request:async()=>{requests++;return{release:async()=>{releases++;},addEventListener(){}};}}});
  play(h);h.run('syncWakeLock();syncWakeLock()');await h.flush();assert.equal(requests,1);
  h.click('pauseBtn');await h.flush();assert.equal(releases,1);
  h.click('pauseBtn');await h.flush();assert.equal(requests,2);
});
