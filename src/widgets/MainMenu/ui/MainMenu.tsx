import { useEffect, useMemo, useRef, useState } from 'react';
import packageInfo from '../../../../package.json';
import {
	DEFAULT_MATCH_CLOCK,
	isMatchClock,
	MATCH_CLOCK_LIMITS,
	type MatchClock,
} from '../../../entities/Match/model/clock';
import { FREE_FOR_ALL_COLORS } from '../../../entities/Match/model/colors';
import {
	MAX_WORMS_PER_PLAYER,
	MAX_WORMS_PER_TEAM,
	type PartyFormat,
} from '../../../entities/Match/model/match';
import { parseTerrainSeed } from '../../../entities/Terrain/model/seed';
import {
	isTerrainMode,
	TERRAIN_MODES,
	type TerrainMode,
} from '../../../entities/Terrain/model/terrainMode';
import { PLAYER_NAME_LIMIT } from '../../../entities/Worm/model/names';
import { useI18n } from '../../../shared/i18n';
import type { TranslationKey } from '../../../shared/i18n/translations';
import { type LobbyClient, type LobbyProvider, renderUrl } from '../../../shared/realtime/client';
import { hasSavedGame, loadGame, type SavedGame } from '../../Gameplay/model/saveGame';
import aboutArt from '../assets/main-screen/about.webp';
import controlsArt from '../assets/main-screen/controls.webp';
import loadArt from '../assets/main-screen/load.webp';
import newGameArt from '../assets/main-screen/new_game.webp';
import { keepMenuPointerUnlocked } from '../model/releasePointerLock';
import styles from './MainMenu.module.css';
import { OnlineLobby } from './OnlineLobby';

const { version } = packageInfo;
const menuArt = { newGame: newGameArt, load: loadArt, controls: controlsArt, about: aboutArt };
function CardArt({ kind }: { kind: keyof typeof menuArt }) {
	return (
		// biome-ignore lint/performance/noImgElement: Bundled menu artwork displayed without resizing requests.
		<img src={menuArt[kind].src} width={1448} height={1086} alt='' className={styles.art} />
	);
}

export function MainMenu({
	onStart,
	onLoad,
	onlineClient,
}: {
	onStart: (
		count: number,
		mode: 'pvp' | 'bot',
		party?: PartyFormat,
		playerNames?: string[],
		clock?: MatchClock,
		seed?: number,
		terrainMode?: TerrainMode,
		wormsPerTeam?: number
	) => Promise<void>;
	onLoad: (save: SavedGame) => void;
	onlineClient: LobbyClient;
}) {
	const { t, language, setLanguage } = useI18n();
	const [screen, setScreen] = useState<'home' | 'setup' | 'controls' | 'about' | 'lobby'>('home');
	const [inviteRoom, setInviteRoom] = useState<string>();
	const [count, setCount] = useState(3);
	const [seedInput, setSeedInput] = useState('');
	const [terrainMode, setTerrainMode] = useState<TerrainMode>('pangea');
	const seed = seedInput.trim() ? parseTerrainSeed(seedInput.trim()) : undefined;
	const [matchMinutes, setMatchMinutes] = useState(String(DEFAULT_MATCH_CLOCK.matchSeconds / 60));
	const [turnSeconds, setTurnSeconds] = useState(String(DEFAULT_MATCH_CLOCK.turnSeconds));
	const clock = useMemo(
		() => ({ matchSeconds: Number(matchMinutes) * 60, turnSeconds: Number(turnSeconds) }),
		[matchMinutes, turnSeconds]
	);
	const [teamRotation, setTeamRotation] = useState(false);
	const [wormsPerPlayer, setWormsPerPlayer] = useState(1);
	const [wormsPerTeam, setWormsPerTeam] = useState(8);
	const [party, setParty] = useState<PartyFormat>();
	const [players, setPlayers] = useState(4);
	const [playerNames, setPlayerNames] = useState<Record<number, string>>({});
	const [provider, setProvider] = useState<LobbyProvider>(onlineClient.provider);
	const [lobbyRoster, setLobbyRoster] = useState<number>();
	const [selectedMode, setSelectedMode] = useState<'pvp' | 'bot' | 'lobby'>('pvp');
	const validClock = isMatchClock(clock);
	const [saved, setSaved] = useState(false);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<TranslationKey>();
	const title = useRef<HTMLHeadingElement>(null);
	useEffect(() => {
		let live = true;
		hasSavedGame()
			.then((value) => {
				if (live) setSaved(value);
			})
			.catch(() => {
				if (live) setError('storageError');
			});
		return () => {
			live = false;
		};
	}, []);
	useEffect(() => keepMenuPointerUnlocked(document), []);
	useEffect(
		() => onlineClient.subscribe((view) => setLobbyRoster(view.room?.roster)),
		[onlineClient]
	);
	useEffect(() => {
		const room = new URL(window.location.href).searchParams.get('room');
		if (room) {
			onlineClient.provider =
				renderUrl === 'same-origin' ||
				new URL(window.location.href).searchParams.get('server') === 'render'
					? 'render'
					: 'cloudflare';
			setProvider(onlineClient.provider);
			setInviteRoom(room.toUpperCase());
			setScreen('lobby');
		}
	}, [onlineClient]);
	useEffect(() => {
		title.current?.focus();
		const back = (event: KeyboardEvent) => {
			if (event.code === 'Escape') {
				if (onlineClient.snapshot.status !== 'idle') onlineClient.leave();
				const url = new URL(window.location.href);
				url.searchParams.delete('room');
				url.searchParams.delete('server');
				window.history.replaceState(null, '', url);
				setInviteRoom(undefined);
				setScreen('home');
			}
		};
		window.addEventListener('keydown', back);
		return () => window.removeEventListener('keydown', back);
	}, [onlineClient]);
	const navigate = (value: typeof screen) => {
		if (screen === 'lobby' && value !== 'lobby') onlineClient.leave();
		if (screen === 'lobby' && value !== 'lobby') {
			const url = new URL(window.location.href);
			url.searchParams.delete('room');
			url.searchParams.delete('server');
			window.history.replaceState(null, '', url);
			setInviteRoom(undefined);
		}
		setScreen(value);
	};
	useEffect(() => {
		if (screen !== 'home') title.current?.focus();
	}, [screen]);
	const load = async () => {
		setBusy(true);
		setError(undefined);
		try {
			const value = await loadGame();
			if (!value) {
				setSaved(false);
				return;
			}
			onLoad(value);
		} catch {
			setError('loadError');
		} finally {
			setBusy(false);
		}
	};
	const start = async () => {
		if (busy || !validClock || seed === null) return;
		if (selectedMode === 'lobby') {
			onlineClient.provider = provider;
			navigate('lobby');
			return;
		}
		setBusy(true);
		setError(undefined);
		try {
			const format = selectedMode === 'bot' ? undefined : party;
			await onStart(
				format ? players : count,
				selectedMode,
				format,
				format === 'freeForAll'
					? Array.from({ length: players }, (_, index) => playerNames[index] ?? '')
					: undefined,
				clock,
				seed,
				terrainMode,
				format === 'freeForAll'
					? wormsPerPlayer
					: format === 'teams' && teamRotation
						? wormsPerTeam
						: undefined
			);
		} catch {
			setError('startError');
		} finally {
			setBusy(false);
		}
	};
	const keys: [string, TranslationKey][] = [
		['← →', 'move'],
		['↑ ↓', 'aim'],
		['Enter', 'jump'],
		['Backspace', 'highJump'],
		['Backspace × 2', 'backflip'],
		['Space', 'shoot'],
		['F1 / F2 / F4 / F5 / F7', 'weapons'],
		['Q', 'switchWeapon'],
		['1–5', 'fuse'],
		['1–5', 'sheepFuse'],
		[t('rightMouse'), 'weaponMenu'],
		[t('mouseWheel'), 'cameraZoom'],
		[t('leftDrag'), 'cameraPan'],
		['Esc', 'pause'],
	];
	return (
		<section className={styles.screen} aria-label={t('gameMenu')}>
			<div className={styles.stars} aria-hidden='true'>
				{Array.from({ length: 22 }, (_, i) => (
					<span
						// biome-ignore lint/suspicious/noArrayIndexKey: Fixed decorative star positions never reorder.
						key={`star-${i}`}
						style={{
							left: `${(i * 47 + 7) % 100}%`,
							top: `${(i * 31 + 9) % 100}%`,
							fontSize: i % 3 === 0 ? 19 : 10,
						}}
					>
						✦
					</span>
				))}
			</div>
			<div className={styles.shell}>
				<header className={styles.header}>
					<a
						className={styles.wordmark}
						href='https://github.com/Ragna13377/worms-js'
						target='_blank'
						rel='noreferrer'
					>
						WORMS<span>JS</span>
					</a>
					<fieldset className={styles.languages} aria-label={t('language')}>
						{(['ru', 'en'] as const).map((locale) => (
							<button
								type='button'
								key={locale}
								aria-pressed={language === locale}
								onClick={() => setLanguage(locale)}
							>
								{locale.toUpperCase()}
							</button>
						))}
					</fieldset>
				</header>
				{screen === 'home' ? (
					<div className={styles.homeContent}>
						<div className={styles.grid}>
							{(['newGame', 'load', 'controls', 'about'] as const).map((item) => (
								<button
									key={item}
									type='button'
									className={styles.card}
									disabled={item === 'load' && (!saved || busy)}
									onClick={() =>
										item === 'newGame'
											? navigate('setup')
											: item === 'load'
												? void load()
												: navigate(item)
									}
								>
									<CardArt kind={item} />
									<div className={styles.cardText}>
										<h2>{item === 'load' && busy ? t('loading') : t(item)}</h2>
									</div>
								</button>
							))}
						</div>
					</div>
				) : (
					<div
						className={`${styles.panel} ${styles.aboutPanel} ${screen === 'setup' ? styles.setupPanel : ''}`}
					>
						<div className={styles.panelHeader}>
							<button
								type='button'
								className={styles.backArrow}
								aria-label={t('back')}
								onClick={() => navigate('home')}
							>
								<svg viewBox='0 0 64 48' aria-hidden='true'>
									<path
										d='M28 5 5 24l23 19V32h29V16H28Z'
										fill='#9b6337'
										stroke='#261c37'
										strokeWidth='4'
										strokeLinejoin='round'
										transform='translate(0 2)'
									/>
									<path
										d='M28 3 5 22l23 19V30h29V14H28Z'
										fill='#ffd478'
										stroke='#261c37'
										strokeWidth='3'
										strokeLinejoin='round'
									/>
									<path
										d='m13 21 11-9M33 18h18'
										fill='none'
										stroke='#fff0b7'
										strokeWidth='3'
										strokeLinecap='round'
									/>
								</svg>
							</button>
							<h1 ref={title} tabIndex={-1} className={styles.heading}>
								{t(screen === 'setup' ? 'newGame' : screen)}
								{screen === 'lobby' &&
									!party &&
									!onlineClient.snapshot.room?.party &&
									(lobbyRoster !== undefined || !inviteRoom) &&
									` ${lobbyRoster ?? count} VS ${lobbyRoster ?? count}`}
							</h1>
						</div>
						{screen === 'lobby' ? (
							<OnlineLobby
								client={onlineClient}
								count={count}
								party={party}
								wormsPerTeam={
									party === 'freeForAll'
										? wormsPerPlayer
										: party === 'teams' && teamRotation
											? wormsPerTeam
											: undefined
								}
								clock={clock}
								seed={seed ?? undefined}
								terrainMode={terrainMode}
								roomId={inviteRoom}
								onLeave={() => navigate('home')}
							/>
						) : screen === 'setup' ? (
							<>
								<div className={`${styles.setupBody} ${styles.scroller}`}>
									<fieldset className={styles.fieldset}>
										<legend>{t('mode')}</legend>
										<div className={styles.options}>
											{(['pvp', 'bot', 'lobby'] as const).map((mode) => (
												<label key={mode} className={`${styles.option} ${styles.modeOption}`}>
													<input
														type='radio'
														name='mode'
														value={mode}
														checked={mode === selectedMode}
														onChange={() => {
															setSelectedMode(mode);
														}}
													/>
													<strong>
														{t(mode === 'lobby' ? 'lobby' : mode === 'bot' ? 'bot' : 'local')}
													</strong>
													<small>{t(`${mode}Hint`)}</small>
												</label>
											))}
										</div>
									</fieldset>
									<fieldset className={styles.fieldset}>
										<legend>{t('roster')}</legend>
										{selectedMode === 'lobby' && renderUrl === 'same-origin' && (
											<div className={styles.setupSelect}>
												{t('roomServer')} · Render Free{' '}
												<a
													href='https://wjamaral.github.io/worms-js/'
													target='_blank'
													rel='noreferrer'
												>
													Cloudflare ↗
												</a>
											</div>
										)}
										{selectedMode === 'lobby' && renderUrl !== 'same-origin' && (
											<label className={styles.setupSelect}>
												{t('roomServer')}
												<select
													value={provider}
													onChange={(event) =>
														setProvider(event.target.value === 'render' ? 'render' : 'cloudflare')
													}
												>
													<option value='cloudflare'>Cloudflare</option>
													<option value='render' disabled={!renderUrl}>
														Render Free
													</option>
												</select>
											</label>
										)}
										<label className={styles.setupSelect}>
											{t('partyFormat')}
											<select
												disabled={selectedMode === 'bot'}
												value={selectedMode === 'bot' ? '' : (party ?? '')}
												onChange={(event) => {
													const value = event.target.value;
													setParty(value === 'teams' || value === 'freeForAll' ? value : undefined);
												}}
											>
												<option value=''>{t('classicFormat')}</option>
												<option value='teams'>{t('partyTeams')}</option>
												<option value='freeForAll'>{t('partyFreeForAll')}</option>
											</select>
										</label>
										{party === 'teams' && selectedMode !== 'bot' && (
											<label className={styles.setupSelect}>
												<input
													type='checkbox'
													checked={teamRotation}
													onChange={(e) => setTeamRotation(e.target.checked)}
												/>
												{t('teamRotation')}
											</label>
										)}
										{party === 'freeForAll' && selectedMode !== 'bot' && (
											<label className={styles.setupSelect}>
												{t('wormsPerPlayer')}
												<select
													value={wormsPerPlayer}
													onChange={(event) => setWormsPerPlayer(Number(event.target.value))}
												>
													{Array.from({ length: MAX_WORMS_PER_PLAYER }, (_, i) => i + 1).map(
														(value) => (
															<option key={value} value={value}>
																{value}
															</option>
														)
													)}
												</select>
											</label>
										)}
										{party === 'teams' && selectedMode !== 'bot' && teamRotation && (
											<label className={styles.setupSelect}>
												{t('wormsPerTeam')}
												<select
													value={wormsPerTeam}
													onChange={(event) => setWormsPerTeam(Number(event.target.value))}
												>
													{Array.from({ length: MAX_WORMS_PER_TEAM }, (_, i) => i + 1).map(
														(value) => (
															<option key={value} value={value}>
																{value}
															</option>
														)
													)}
												</select>
											</label>
										)}
										{party && selectedMode === 'pvp' && (
											<label className={styles.setupSelect}>
												{t('playerCount')}
												<select
													value={players}
													onChange={(event) => setPlayers(Number(event.target.value))}
												>
													{Array.from({ length: 9 }, (_, index) => index + 2).map((value) => (
														<option key={value} value={value}>
															{value}
														</option>
													))}
												</select>
											</label>
										)}
										{party === 'freeForAll' && selectedMode === 'pvp' && (
											<div className={styles.playerNames}>
												{FREE_FOR_ALL_COLORS.slice(0, players).map((color, index) => (
													<label key={color} className={styles.playerName}>
														<span
															aria-hidden='true'
															className={styles.playerColor}
															style={{ background: color }}
														/>
														<span>
															{t('playerName')} {index + 1}
														</span>
														<input
															value={playerNames[index] ?? ''}
															maxLength={PLAYER_NAME_LIMIT}
															onChange={(event) => {
																const name = event.currentTarget.value;
																setPlayerNames((current) => ({ ...current, [index]: name }));
															}}
														/>
													</label>
												))}
											</div>
										)}
										<div className={styles.options}>
											{(!party || selectedMode === 'bot') &&
												([1, 2, 3] as const).map((value, i) => (
													<label key={value} className={styles.option}>
														<input
															type='radio'
															name='roster'
															value={value}
															checked={count === value}
															onChange={() => setCount(value)}
														/>
														<strong>{t((['duel', 'pairs', 'squads'] as const)[i])}</strong>
														<span className={styles.count}>
															{value}
															<em>vs</em>
															{value}
														</span>
													</label>
												))}
										</div>
									</fieldset>
									<fieldset className={styles.fieldset}>
										<legend>{t('terrain')}</legend>
										<div className={styles.clockFields}>
											<label className={`${styles.setupSelect} ${styles.terrainModeSelect}`}>
												{t('terrainMode')}
												<select
													name='terrainMode'
													value={terrainMode}
													onChange={(event) => {
														const value = event.currentTarget.value;
														if (isTerrainMode(value)) setTerrainMode(value);
													}}
												>
													{TERRAIN_MODES.map((mode) => (
														<option key={mode} value={mode}>
															{mode === 'pangea' ? 'Pangea' : t(mode)}
														</option>
													))}
												</select>
											</label>
											<label className={`${styles.playerName} ${styles.seedField}`}>
												<span>SEED</span>
												<input
													inputMode='numeric'
													placeholder={t('randomSeed')}
													value={seedInput}
													aria-invalid={seed === null}
													aria-describedby={seed === null ? 'terrain-seed-error' : undefined}
													onChange={(event) => setSeedInput(event.currentTarget.value)}
												/>
											</label>
											{seed === null && (
												<p id='terrain-seed-error' role='alert'>
													{t('invalidTerrainSeed')}
												</p>
											)}
										</div>
									</fieldset>
									<fieldset className={styles.fieldset}>
										<legend>{t('roomClock')}</legend>
										<div className={styles.clockFields}>
											<label className={styles.playerName}>
												<span>{t('matchMinutes')}</span>
												<input
													type='number'
													min={MATCH_CLOCK_LIMITS.matchMinutes.min}
													max={MATCH_CLOCK_LIMITS.matchMinutes.max}
													step={1}
													value={matchMinutes}
													onChange={(event) => setMatchMinutes(event.currentTarget.value)}
												/>
											</label>
											<label className={styles.playerName}>
												<span>{t('turnSeconds')}</span>
												<input
													type='number'
													min={MATCH_CLOCK_LIMITS.turnSeconds.min}
													max={MATCH_CLOCK_LIMITS.turnSeconds.max}
													step={1}
													value={turnSeconds}
													onChange={(event) => setTurnSeconds(event.currentTarget.value)}
												/>
											</label>
											{!validClock && <p role='alert'>{t('invalidRoomClock')}</p>}
										</div>
									</fieldset>
								</div>
								<div className={styles.startRow}>
									<button
										type='button'
										className={styles.primary}
										disabled={busy || !validClock || seed === null}
										onClick={() => void start()}
									>
										{t(selectedMode === 'lobby' ? 'createRoom' : busy ? 'starting' : 'start')}
									</button>
								</div>
							</>
						) : screen === 'controls' ? (
							<dl className={`${styles.controls} ${styles.scroller}`}>
								{keys.map(([key, action]) => (
									<div key={action}>
										<dt>
											<kbd>{key}</kbd>
										</dt>
										<dd>{t(action)}</dd>
									</div>
								))}
							</dl>
						) : (
							<div className={styles.aboutBody}>
								<div className={styles.aboutCopy}>
									<p>
										<strong>Worms.js</strong>
										{t('aboutIntro')}
										<em>Worms Armageddon</em>
										{t('aboutIdea')}
									</p>
									<p>{t('aboutRespect')}</p>
									<p>
										{t('aboutFeedback')}{' '}
										<a
											className={styles.issueLink}
											href='https://github.com/Ragna13377/worms-js/issues'
											target='_blank'
											rel='noreferrer'
										>
											GitHub Issues
										</a>
										.
									</p>
								</div>
							</div>
						)}
					</div>
				)}
				{error && (
					<p className={styles.error} role='alert'>
						{t(error)}
					</p>
				)}
				<footer className={styles.footer}>
					<span className={styles.footerBrand}>
						<span>© WORMS JS</span>
						<a
							className={styles.version}
							href='https://github.com/wjamaral/worms-js#release-notes'
							target='_blank'
							rel='noreferrer'
							aria-label={`${t('releaseNotes')} · v${version}`}
						>
							v{version}
						</a>
					</span>
					<span>
						<a href='https://github.com/wjamaral/worms-js' target='_blank' rel='noreferrer'>
							WJAMARAL
						</a>
						<span className={styles.dot} aria-hidden='true'>
							✦
						</span>
						<a href='https://github.com/Ragna13377/worms-js' target='_blank' rel='noreferrer'>
							RAGNA13377
						</a>{' '}
						<span className={styles.dot}>✦</span> 2026
					</span>
				</footer>
			</div>
		</section>
	);
}
