import type { BattleResult } from '../game/Battle';
import { HANDLER, type MissionDef } from '../data/missions';
import type { Settlement } from '../game/economy';
import { RANKS } from '../data/progression';
import { REGIONS } from '../expedition/regions';
import { MATERIALS, type MaterialId } from '../expedition/crafting';
import { starsOf } from '../data/contracts';

const nextRegion = (id?: string) => REGIONS[REGIONS.findIndex((r) => r.id === id) + 1]?.name;

interface Props {
  result: BattleResult;
  settlement: Settlement;
  mission: MissionDef;
  credits: number;
  onContinue: () => void;
  onRetry: () => void;
}

export function ResultScreen({ result, settlement: st, mission, credits, onContinue, onRetry }: Props) {
  const mm = Math.floor(result.time / 60), ss = Math.floor(result.time % 60).toString().padStart(2, '0');
  const rankedUp = st.rankAfter > st.rankBefore;
  const sw = mission.swarm ? result.swarm ?? { wave: 0, mats: {} } : null;
  return (
    <div className={`result-root ${result.victory || (sw && sw.wave > 0) ? 'victory' : 'defeat'}`}>
      <div className="result-box panel">
        {sw ? (
          <div className="result-tag">RUN OVER{st.newBest && <span className="best-tag">NEW BEST WAVE</span>}</div>
        ) : (
          <div className="result-tag">{result.victory ? 'MISSION COMPLETE' : 'MISSION FAILED'}{st.newBest && <span className="best-tag">NEW BEST TIME</span>}</div>
        )}
        <h1>{sw ? `Wave ${sw.wave} cleared` : mission.name}</h1>
        {mission.contract && <div className="result-stars">{'★'.repeat(starsOf(mission))}<i>{'★'.repeat(5 - starsOf(mission))}</i></div>}
        <div className="result-stats">
          <div><span>Kills</span><b className="mono">{result.kills}</b></div>
          <div><span>Damage dealt</span><b className="mono">{result.damageDealt}</b></div>
          <div><span>Damage taken</span><b className="mono">{result.damageTaken}</b></div>
          <div><span>Time</span><b className="mono">{mm}:{ss}</b></div>
        </div>
        {!sw && <div className="result-breakdown">
          {result.breakdown.map((b) => (
            <div key={b.label}><span>{b.label}</span><b className="mono">+₵ {b.amount.toLocaleString()}</b></div>
          ))}
          {st.rankBonus > 0 && <div><span>Rank pay bonus ({RANKS[st.rankBefore].title})</span><b className="mono">+₵ {st.rankBonus.toLocaleString()}</b></div>}
          {!!st.bossReward?.duplicateCredits && <div><span>Duplicate boss part payout</span><b className="mono">+₵ {st.bossReward.duplicateCredits.toLocaleString()}</b></div>}
          <div className="neg">
            <span>Repair bill{sw ? ' (none in Swarm Rush)' : st.repairCovered ? ' (covered by client)' : ''}</span>
            <b className="mono">{st.repair > 0 ? `−₵ ${st.repair.toLocaleString()}` : '₵ 0'}</b>
          </div>
          <div className="total"><span>Net credits</span><b className="mono credits">₵ {st.net.toLocaleString()}</b></div>
          <div className="balance"><span>New balance</span><b className="mono">₵ {credits.toLocaleString()}</b></div>
        </div>}
        <div className="result-extra">
          <div className={`xp-line ${rankedUp ? 'up' : ''}`}>
            <span>+{st.xp} XP</span>
            {rankedUp && <b>PROMOTED: {RANKS[st.rankAfter].title.toUpperCase()}</b>}
          </div>
          {st.firstClear && <div className="unlock-line">{mission.expedition ? `${mission.name} cleared. ${nextRegion(mission.region) ? `${nextRegion(mission.region)} is now open, and you gained 6 renown.` : 'The expedition is complete. The war is over.'}` : 'Operation cleared.'}</div>}
          {st.bossReward && (
            <div className="salvage rare">
              <span>BOSS REWARD</span>
              <b>{st.bossReward.name}</b>
              <small>{st.bossReward.duplicateCredits ? `Already in your hangar: paid out ₵ ${st.bossReward.duplicateCredits.toLocaleString()} instead.` : 'A rare part you cannot buy anywhere. Equip it in the garage.'}</small>
            </div>
          )}
          {result.victory && mission.debrief && (
            <div className="debrief"><span>{mission.chapter} · {HANDLER.toUpperCase()}</span><p>{mission.debrief}</p></div>
          )}
          {sw && (
            <div className="salvage">
              <span>MATERIALS BANKED</span>
              {Object.keys(sw.mats).length ? Object.entries(sw.mats).map(([k, n]) => <b key={k} style={{ color: MATERIALS[k as MaterialId]?.color }}>{n} × {MATERIALS[k as MaterialId]?.name ?? k}</b>) : <b>None this run</b>}
              <small>Already in your expedition pack. Use them to craft at beacons and for Refit Bay upgrades.</small>
            </div>
          )}
          {st.salvage.length > 0 && (
            <div className="salvage">
              <span>SALVAGE RECOVERED</span>
              {st.salvage.map((s) => <b key={s.id}>{s.name}</b>)}
              <small>Added to your inventory. Equip it in the garage.</small>
            </div>
          )}
        </div>
        <div className="result-buttons">
          <button className="btn" onClick={onRetry}>{sw ? 'RUN AGAIN' : result.victory ? 'REPLAY' : 'RETRY'}</button>
          <button className="btn primary" onClick={onContinue}>RETURN TO BASE</button>
        </div>
      </div>
    </div>
  );
}
