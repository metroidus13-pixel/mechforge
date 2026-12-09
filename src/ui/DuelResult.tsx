import type { BattleResult } from '../game/Battle';

export function DuelResult({ result, opponent, onLobby }: { result: BattleResult; opponent: string; onLobby: () => void }) {
  const mm = Math.floor(result.time / 60), ss = Math.floor(result.time % 60).toString().padStart(2, '0');
  return (
    <div className={`result-root ${result.victory ? 'victory' : 'defeat'}`}>
      <div className="result-box panel">
        <div className="result-tag">{result.victory ? 'DUEL WON' : 'DUEL LOST'}</div>
        <h1>vs {opponent}</h1>
        <div className="result-stats">
          <div><span>Result</span><b className="mono">{result.victory ? 'WIN' : 'LOSS'}</b></div>
          <div><span>Damage dealt</span><b className="mono">{result.damageDealt}</b></div>
          <div><span>Damage taken</span><b className="mono">{result.damageTaken}</b></div>
          <div><span>Time</span><b className="mono">{mm}:{ss}</b></div>
        </div>
        <div className="result-buttons">
          <button className="btn primary" onClick={onLobby}>BACK TO DUEL LOBBY (REMATCH)</button>
        </div>
      </div>
    </div>
  );
}
