import { useCallback, useEffect, useRef, useState } from 'react';
import { MainMenu } from './ui/MainMenu';
import { BattleView } from './ui/BattleView';
import { ResultScreen } from './ui/ResultScreen';
import { Garage } from './ui/Garage';
import { loadProfile, saveProfile, defaultProfile, battleLoadout, duelLoadout, type Profile } from './save/storage';
import type { MissionDef } from './data/missions';
import type { BattleResult } from './game/Battle';
import { audio } from './engine/AudioEngine';
import { PartyNet, type StartInfo } from './net/PartyNet';
import { MODES, onlineFrame } from './net/modes';
import { setUltra } from './engine/gfxTier';
import { computeMechStats } from './mech/stats';
import { setDuelRules } from './data/duelBalance';
import { OnlineLobby } from './ui/OnlineLobby';
import { DuelResult } from './ui/DuelResult';
import type { OnlineSetup } from './game/Battle';
import type { ArenaId } from './data/missions';
import { boardStage, settleBattle, settleBoss, type Settlement } from './game/economy';
import { getRegion } from './expedition/regions';
import { MIMIC_PARTS, getPart, hasPart } from './data/parts';
import { getWeapon } from './data/weapons';
import { EXPEDITION } from './data/missions';
import { EMPTY_EXPEDITION } from './expedition/Director';
import { ExpeditionScreen } from './ui/ExpeditionScreen';
import { BountiesScreen } from './ui/BountiesScreen';
import { generateBoard, fillBoard, BOARD_SIZE, REFRESH_COST } from './data/contracts';
import { SwarmScreen } from './ui/SwarmScreen';
import { SWARM_ARENAS, swarmMaterials } from './game/swarm';
import type { MaterialId } from './expedition/crafting';

const swarmMission = (arena: ArenaId): MissionDef => ({
  id: 'swarm', name: `Swarm Rush · ${SWARM_ARENAS.find((a) => a.id === arena)?.name ?? ''}`, arena, difficulty: 4, reward: 0, enemies: [], tips: [], swarm: true,
  briefing: 'Endless waves. Each one bigger and tougher than the last. Kills drop materials.',
});
import { rankIndex } from './data/progression';

type Screen = { id: 'menu' } | { id: 'swarm' } | { id: 'expedition' } | { id: 'bounties' } | { id: 'garage'; back?: 'expedition' } | { id: 'duel' } | { id: 'duelResult'; result: BattleResult; opponent: string; mode: string } | { id: 'battle'; mission: MissionDef; run: number; duel?: OnlineSetup } | { id: 'result'; mission: MissionDef; result: BattleResult; settlement: Settlement };

export default function App() {
  const [profile, setProfile] = useState<Profile>(() => loadProfile());
  const [screen, setScreen] = useState<Screen>({ id: 'menu' });
  // garage and menu previews follow the chosen graphics tier too
  setUltra(profile.settings.quality === 'ultra');
  // duels play on their own balance table (every part a sidegrade); the expedition keeps the normal one
  setDuelRules(screen.id === 'duel' || screen.id === 'duelResult' || (screen.id === 'battle' && !!screen.duel && MODES[screen.duel.mode].frame === 'duel'));
  const profileRef = useRef(profile);
  const netRef = useRef<PartyNet | null>(null);
  const duelNet = () => (netRef.current ??= new PartyNet());
  profileRef.current = profile;

  useEffect(() => saveProfile(profile), [profile]);
  useEffect(() => {
    audio.setVolume(profile.settings.volume);
  }, [profile.settings.volume]);
  useEffect(() => {
    audio.musicVolume = profile.settings.music;
  }, [profile.settings.music]);
  useEffect(() => {
    audio.music(screen.id === 'battle' ? 'battle' : 'menu');
    if (screen.id === 'battle' && !screen.duel) netRef.current?.leave();
  }, [screen.id]);
  // the bounty board is always stocked
  useEffect(() => {
    if (profile.contracts.length === 0)
      setProfile((p) => ({ ...p, contracts: generateBoard(boardStage(p), rankIndex(p.xp)) }));
    // boards from before star ratings get the missing 4 and 5 star contracts
    else if (profile.contracts.length < BOARD_SIZE)
      setProfile((p) => ({ ...p, contracts: fillBoard(p.contracts, boardStage(p), rankIndex(p.xp)) }));
  }, [profile.contracts.length]);

  const startOnline = useCallback((info: StartInfo) => {
    const net = duelNet();
    const others = info.players.filter((p) => p.slot !== net.mySlot).map((p) => p.name);
    const mission: MissionDef = info.mode === 'coop_exp' ? { ...EXPEDITION, name: 'Co-op Expedition' } : info.mode === 'coop_swarm'
      ? { ...swarmMission(info.arena), id: 'online', name: 'Co-op Swarm Rush' }
      : { id: 'online', name: MODES[info.mode].name, arena: info.arena, difficulty: 1, reward: 0, enemies: [], tips: [], briefing: MODES[info.mode].text };
    void others;
    setScreen({ id: 'battle', mission, run: Date.now(), duel: { net, mode: info.mode, players: info.players, slot: net.mySlot, seed: info.seed } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const finishDuel = useCallback((result: BattleResult, opponent: string, mode: string) => {
    setProfile((p) => ({ ...p, duelWins: p.duelWins + (result.victory ? 1 : 0), duelLosses: p.duelLosses + (result.victory ? 0 : 1) }));
    setScreen({ id: 'duelResult', result, opponent, mode });
  }, []);

  const finish = useCallback((mission: MissionDef, result: BattleResult) => {
    // settle once, from the profile as it is now, so the result screen and the save agree
    const settled = settleBattle(profileRef.current, mission, result);
    const settlement = settled.settlement;
    const next = settled.profile;
    profileRef.current = next;
    setProfile(next);
    setScreen({ id: 'result', mission, result, settlement });
  }, []);

  if (screen.id === 'battle') {
    const mission = screen.mission;
    const duel = screen.duel;
    return (
      <BattleView
        key={screen.run}
        duel={duel}
        expedition={mission.expedition && !(duel && duel.slot !== 0) ? {
          state: profile.expedition ?? EMPTY_EXPEDITION,
          save: (st) => setProfile((p) => ({ ...p, expedition: st })),
          bank: (c) => setProfile((p) => ({ ...p, credits: p.credits + c })),
          cleared: profile.regionsCleared,
          bossDefeated: (id) => {
            const region = getRegion(id);
            const line = settleBoss(profileRef.current, id, region).line;
            setProfile((p) => { const n = settleBoss(p, id, region).profile; profileRef.current = n; return n; });
            return line;
          },
          salvage: () => {
            const left = MIMIC_PARTS.filter((id) => !profileRef.current.owned.includes(id));
            if (!left.length) return null;
            const id = left[Math.floor(Math.random() * left.length)];
            setProfile((p) => { const n = { ...p, owned: p.owned.includes(id) ? p.owned : [...p.owned, id] }; profileRef.current = n; return n; });
            profileRef.current = { ...profileRef.current, owned: [...profileRef.current.owned, id] };
            return getPart(id).name;
          },
          champions: profile.champions,
          championDefeated: (id) => {
            setProfile((p) => { const n = p.champions.includes(id) ? p : { ...p, champions: [...p.champions, id] }; profileRef.current = n; return n; });
          },
          relic: (id) => {
            if (profileRef.current.owned.includes(id)) return null;
            setProfile((p) => { const n = { ...p, owned: p.owned.includes(id) ? p.owned : [...p.owned, id] }; profileRef.current = n; return n; });
            profileRef.current = { ...profileRef.current, owned: [...profileRef.current.owned, id] };
            return hasPart(id) ? getPart(id).name : getWeapon(id).name;
          },
        } : undefined}
        swarm={mission.swarm || (duel && duel.mode === 'coop_exp' && duel.slot !== 0) ? {
          bank: (c: number) => setProfile((p) => { const n = { ...p, credits: p.credits + c }; profileRef.current = n; return n; }),
          materials: swarmMaterials(profile.regionsCleared),
          best: profile.swarmBest,
          loot: (mats) => setProfile((p) => {
            const m = { ...p.expedition.inv.materials };
            for (const [k, n] of Object.entries(mats)) m[k as MaterialId] = (m[k as MaterialId] ?? 0) + (n ?? 0);
            const next = { ...p, expedition: { ...p.expedition, inv: { ...p.expedition.inv, materials: m } } };
            profileRef.current = next;
            return next;
          }),
        } : undefined}
        onMenu={() => setScreen({ id: duel ? 'duel' : 'menu' })}
        onGarage={() => setScreen(duel ? { id: 'duel' } : { id: 'garage', back: 'expedition' })}
        mission={mission}
        loadout={duel ? onlineFrame(duel.mode, { duel: duelLoadout(profile), main: battleLoadout(profile), boss: duel.players.find((p) => p.slot === duel.slot)?.boss ?? '' }) : battleLoadout(profile)}
        settings={profile.settings}
        onFinish={(r) => (duel && duel.mode === 'coop_exp' ? setScreen({ id: 'duel' }) : duel && !MODES[duel.mode].pvp ? finish(mission, r) : duel ? finishDuel(r, 'vs ' + duel.players.filter((p) => p.slot !== duel.slot).map((p) => p.name).join(', '), MODES[duel.mode].name) : finish(mission, r))}
        onQuit={() => {
          if (duel && !MODES[duel.mode].pvp) { duel.net.send({ t: 'ev', e: 'quit', d: {} }); setScreen({ id: 'duel' }); return; }
          if (duel) { duel.net.send({ t: 'dead', by: -1 }); finishDuel({ victory: false, kills: 0, damageDealt: 0, damageTaken: 0, time: 0, credits: 0, breakdown: [], killed: [], online: { victory: false, place: duel.players.length, winners: [] } }, mission.name, MODES[duel.mode].name); return; }
          setScreen({ id: mission.contract ? 'bounties' : mission.swarm ? 'swarm' : 'menu' });
        }}
        onTutorialSeen={() => setProfile((p) => ({ ...p, settings: { ...p.settings, tutorialSeen: true } }))}
      />
    );
  }
  if (screen.id === 'result') {
    return (
      <ResultScreen
        result={screen.result}
        settlement={screen.settlement}
        mission={screen.mission}
        credits={profile.credits}
        onContinue={() => setScreen({ id: screen.mission.id === 'online' ? 'duel' : screen.mission.contract ? 'bounties' : screen.mission.swarm ? 'swarm' : 'menu' })}
        onRetry={() => setScreen(screen.mission.id === 'online' ? { id: 'duel' } : { id: 'battle', mission: screen.mission, run: Date.now() })}
      />
    );
  }
  if (screen.id === 'duel') {
    return (
      <OnlineLobby
        net={duelNet()}
        profile={profile}
        onStart={startOnline}
        onProfile={setProfile}
        onExit={() => setScreen({ id: 'menu' })}
      />
    );
  }
  if (screen.id === 'duelResult') {
    return <DuelResult result={screen.result} opponent={screen.opponent} mode={screen.mode} onLobby={() => setScreen({ id: 'duel' })} />;
  }
  if (screen.id === 'garage') {
    const back = screen.back;
    return <Garage profile={profile} onChange={setProfile} backLabel={back ? 'BACK TO EXPEDITION' : undefined} onExit={() => setScreen(back ? { id: 'battle', mission: EXPEDITION, run: Date.now() } : { id: 'menu' })} />;
  }
  const deploy = (m: MissionDef) => setScreen({ id: 'battle', mission: m, run: Date.now() });
  if (screen.id === 'expedition') {
    return <ExpeditionScreen profile={profile} onDeploy={deploy} onGarage={() => setScreen({ id: 'garage' })} onBack={() => setScreen({ id: 'menu' })} />;
  }
  if (screen.id === 'swarm') {
    return <SwarmScreen profile={profile} onDeploy={(arena) => deploy(swarmMission(arena))} onBack={() => setScreen({ id: 'menu' })} />;
  }
  if (screen.id === 'bounties') {
    return (
      <BountiesScreen
        profile={profile}
        onDeploy={deploy}
        onBack={() => setScreen({ id: 'menu' })}
        onRefresh={() => setProfile((p) => p.credits < REFRESH_COST ? p : ({ ...p, credits: p.credits - REFRESH_COST, contracts: generateBoard(boardStage(p), rankIndex(p.xp)) }))}
      />
    );
  }
  return (
    <MainMenu
      profile={profile}
      onExpedition={() => {
        // straight into the world at your last beacon; the summary screen only shows if the frame can't deploy
        const ready = computeMechStats(battleLoadout(profileRef.current)).issues.length === 0;
        setScreen(ready ? { id: 'battle', mission: EXPEDITION, run: Date.now() } : { id: 'expedition' });
      }}
      onGarage={() => setScreen({ id: 'garage' })}
      onDuel={() => setScreen({ id: 'duel' })}
      onBounties={() => setScreen({ id: 'bounties' })}
      onSwarm={() => setScreen({ id: 'swarm' })}
      onSettings={(s) => setProfile((p) => ({ ...p, settings: s }))}
      onReset={() => setProfile(defaultProfile())}
    />
  );
}
