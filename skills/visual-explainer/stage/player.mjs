/** Page-local guided playback and precomputed Explore selections. */
import {createExplore} from './explore.mjs';
export function createPlayer(scenarios,clock=globalThis,notify=()=>{},tools=createExplore()){
  let scenario=scenarios[0],cursor=0,playing=false,timer=null,disposed=false,remaining=null,deadline=0,hidden=false;
  const selections=new Map();
  function selected(){if(!scenario.explore)return null;if(!selections.has(scenario.id))selections.set(scenario.id,tools.select(scenario.explore,scenario.explore.initial));return selections.get(scenario.id);}
  const state=()=>Object.freeze({scenario:scenario.id,cursor:scenario.explore?Object.keys(scenario.explore.states).indexOf(selected().key):cursor,count:scenario.explore?Object.keys(scenario.explore.states).length:scenario.steps.length,playing});
  const now=()=>clock.performance?.now?.()??clock.now?.()??Date.now();
  function stop(){playing=false;remaining=null;if(timer!==null)clock.clearTimeout(timer);timer=null;}
  function publish(reason='snap'){if(!disposed)notify(state(),reason);}
  function go(i){if(disposed||scenario.explore||!Number.isSafeInteger(i)||i<0||i>=scenario.steps.length)return false;stop();cursor=i;publish();return true;}
  function change(id){const next=scenarios.find(s=>s.id===id);if(disposed||!next)return false;stop();scenario=next;cursor=0;publish();return true;}
  function schedule(){
    const st=scenario.steps[cursor],dwell=Math.max(st.duration??0,2300+(st.caption.length+(st.why??'').length)*30);
    const delay=remaining??dwell;remaining=null;deadline=now()+delay;if(hidden){remaining=delay;return;}
    timer=clock.setTimeout(()=>{timer=null;if(disposed||!playing)return;
      if(cursor===scenario.steps.length-1){stop();publish('pause');return;}
      cursor++;
      // Preserve the ordinary core's final-step behavior for scenes without motion.
      if(cursor===scenario.steps.length-1&&!scenario.steps.some(s=>s.channels||s.rates||s.motionNote))stop();
      publish('advance');if(playing)schedule();
    },delay);
  }
  function toggle(){if(disposed||scenario.explore)return;if(playing){remaining=Math.max(0,deadline-now());playing=false;if(timer!==null)clock.clearTimeout(timer);timer=null;publish('pause');}else{let replay=false;if(cursor===scenario.steps.length-1&&remaining===null){cursor=0;replay=true;}playing=true;schedule();publish(replay?'replay':'play');}}
  function visibility(value){if(disposed||hidden===value)return;hidden=value;if(playing){if(hidden){remaining=Math.max(0,deadline-now());if(timer!==null)clock.clearTimeout(timer);timer=null;}else schedule();}}
  function choose(input){if(disposed||!scenario.explore)return false;const next=tools.select(scenario.explore,input);if(!next||next.key===selected().key)return false;stop();selections.set(scenario.id,next);publish();return true;}
  return {state,go,scenario:change,toggle,stop,visibility,choose,selection:()=>{const s=selected();return s?tools.select(scenario.explore,s.values):null;},reset(){if(disposed||!scenario.explore)return false;stop();selections.set(scenario.id,tools.select(scenario.explore,scenario.explore.initial));publish();return true;},dispose(){stop();disposed=true;}};
}
