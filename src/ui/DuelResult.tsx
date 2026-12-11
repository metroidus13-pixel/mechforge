import type { BattleResult } from '../game/Battle';

const ORD = ['1st', '2nd', '3rd', '4th'];

export function DuelResult({ result, opponent, mode, onLobby }: { result: BattleResult; opponent: string; mode: string; onLobby: () => void }) {
  const mm = Math.floor(result.time / 60), ss = Math.floor(result.time % 60).toString().padStart(2, '0');
  const o = result.online;
  return (
    <div className={`result-root ${result.victory ? 'victory' : 'defeat'}`}>
      <div className="result-box panel">
        <div className="result-tag">{mode.toUpperCase()} · {result.victory ? 'WON' : 'LOST'}</div>
        <h1>{opponent}</h1>
        <div className="result-stats">
          <div><span>Placed</span><b className="mono">{o ? ORD[o.place - 1] ?? `${o.place}th` : result.victory ? '1st' : '2nd'}</b></div>
          <div><span>Damage dealt</span><b className="mono">{result.damageDealt}</b></div>
          <div><span>Damage taken</span><b className="mono">{result.damageTaken}</b></div>
          <div><span>Time</span><b className="mono">{mm}:{ss}</b></div>
        </div>
        {o && o.winners.length > 0 && <div className="unlock-line">{o.winners.length > 1 ? 'Winning team' : 'Winner'}: {o.winners.join(' and ')}</div>}
        <div className="result-buttons">
          <button className="btn primary" onClick={onLobby}>BACK TO ONLINE LOBBY (REMATCH)</button>
        </div>
      </div>
    </div>
  );
}
