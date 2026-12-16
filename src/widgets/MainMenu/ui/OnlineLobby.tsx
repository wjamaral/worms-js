import { useEffect, useState } from 'react';
import { DEFAULT_MATCH_CLOCK, type MatchClock } from '../../../entities/Match/model/clock';
import type { PartyFormat } from '../../../entities/Match/model/match';
import type { TerrainMode } from '../../../entities/Terrain/model/terrainMode';
import { PLAYER_NAME_LIMIT } from '../../../entities/Worm/model/names';
import { useI18n } from '../../../shared/i18n';
import { inviteUrl, type LobbyClient, type LobbyView } from '../../../shared/realtime/client';
import { SEATS } from '../../../shared/realtime/protocol';
import { NetworkPing, OnlineStatus } from '../../../shared/ui/OnlineStatus';
import { CopyInviteButton } from './CopyInviteButton';
import styles from './MainMenu.module.css';

export function OnlineLobby({
	roomId,
	onLeave,
	client,
	count,
	party,
	wormsPerTeam,
	clock,
	seed,
	terrainMode,
}: {
	roomId?: string;
	onLeave: () => void;
	client: LobbyClient;
	count: number;
	party?: PartyFormat;
	wormsPerTeam?: number;
	clock: MatchClock;
	seed?: number;
	terrainMode: TerrainMode;
}) {
	const { t } = useI18n();
	const [view, setView] = useState<LobbyView>(client.snapshot);
	const [starting, setStarting] = useState(false);
	const [nameDraft, setNameDraft] = useState<string>();
	useEffect(() => client.subscribe(setView), [client]);
	useEffect(() => {
		if (view.status === 'disconnected' || view.error) setStarting(false);
	}, [view.status, view.error]);
	useEffect(() => {
		// Defer until after the development setup/cleanup cycle; the client guards in-flight requests.
		const timer = setTimeout(() => {
			if (client.snapshot.status !== 'idle') return;
			if (roomId) void client.joinRoom(roomId);
			else void client.createRoom(count, party, clock, seed, terrainMode, wormsPerTeam);
		}, 0);
		return () => clearTimeout(timer);
	}, [client, roomId, count, party, clock, seed, terrainMode, wormsPerTeam]);
	const credential = view.credential;
	const roomClock = view.room?.clock ?? DEFAULT_MATCH_CLOCK;
	const players = view.room?.players;
	const ownName = players?.find((player) => player.seat === credential?.seat)?.name;
	const playerCount = players?.length ?? view.room?.party?.connected;
	const capacity = view.room?.party ? SEATS.length : 2;
	useEffect(() => {
		if (credential)
			window.history.replaceState(
				null,
				'',
				inviteUrl(window.location.href, credential.roomId, client.provider)
			);
	}, [credential, client.provider]);
	const peerConnected =
		credential?.seat === 'HOST' ? view.room?.guestConnected : view.room?.hostConnected;
	const status =
		view.status === 'connecting' || view.status === 'idle'
			? 'connecting'
			: view.status === 'disconnected'
				? 'lobbyDisconnected'
				: starting || view.room?.matchStarted
					? 'preparingMatch'
					: peerConnected
						? credential && credential.seat !== 'HOST'
							? 'waitingHost'
							: 'opponentConnected'
						: 'waitingOpponent';
	return (
		<div className={`${styles.setupBody} ${styles.scroller} ${styles.lobbyBody}`}>
			<div className={styles.lobbyStatusRow}>
				<p className={styles.lobbyStatus} role='status'>
					<span className={styles.statusDot} aria-hidden='true' />
					{view.room?.party && view.status === 'connected' && !starting && !view.room.matchStarted
						? t(view.room.party.format === 'teams' ? 'partyTeams' : 'partyFreeForAll')
						: t(status)}
					{view.room?.party?.wormsPerTeam !== undefined && (
						<>
							{' '}
							·{' '}
							{view.room.party.format === 'freeForAll'
								? t('wormsPerPlayer')
								: `${t('teamRotation')} · ${t('wormsPerTeam')}`}{' '}
							{view.room.party.wormsPerTeam}
						</>
					)}
					{playerCount !== undefined && (
						<span>
							{' '}
							· {t('playerCount')} {playerCount}/{capacity}
						</span>
					)}
				</p>
				<NetworkPing ping={view.ping} className={styles.lobbyPing} />
			</div>
			{view.room && (
				<div className={styles.clockFields}>
					<span>
						{t('matchMinutes')}: {roomClock.matchSeconds / 60}
					</span>
					<span>
						{t('turnSeconds')}: {roomClock.turnSeconds}
					</span>
				</div>
			)}
			{players && players.length > 0 && (
				<ul className={styles.lobbyPlayers} aria-label={t('playerCount')}>
					{players.map(({ seat, name }, index) => (
						<li key={seat}>
							{view.room?.party?.format === 'teams' && (
								<>{t(index % 2 === 0 ? 'RED' : 'BLUE')} · </>
							)}
							{name || `${t('playerName')} ${index + 1}`}
						</li>
					))}
				</ul>
			)}
			{credential && view.room && (
				<label className={styles.playerName}>
					<span>{t('yourName')}</span>
					<input
						value={nameDraft ?? ownName ?? ''}
						maxLength={PLAYER_NAME_LIMIT}
						disabled={view.status !== 'connected' || starting || view.room.matchStarted}
						onChange={(event) => {
							const name = event.currentTarget.value;
							setNameDraft(name);
							client.send({ type: 'SET_PLAYER_NAME', name });
						}}
					/>
				</label>
			)}
			<div className={styles.inviteArea}>
				{(!credential || credential.seat === 'HOST') && (
					<CopyInviteButton
						invite={
							credential
								? inviteUrl(window.location.href, credential.roomId, client.provider)
								: undefined
						}
					/>
				)}
				<p className={styles.inviteHint}>
					{t(credential && credential.seat !== 'HOST' ? 'joiningMatchHint' : 'shareInviteHint')}
				</p>
			</div>
			{credential?.seat === 'HOST' && (
				<div className={styles.startRow}>
					<button
						type='button'
						className={styles.primary}
						disabled={
							view.status !== 'connected' ||
							!view.room?.ready ||
							starting ||
							!!view.room?.matchStarted
						}
						onClick={() => {
							setStarting(true);
							client.send({ type: 'START' });
						}}
					>
						{t(starting ? 'preparingMatch' : 'startMatch')}
					</button>
				</div>
			)}
			{credential && (
				<output data-testid='room-code' hidden>
					{credential.roomId}
				</output>
			)}
			{view.error && (
				<OnlineStatus
					code={view.error}
					context='menu'
					onRetry={() =>
						credential
							? client.reconnect()
							: roomId
								? void client.joinRoom(roomId)
								: void client.createRoom(count, party, clock, seed, terrainMode, wormsPerTeam)
					}
					busy={view.status === 'connecting'}
					onExit={onLeave}
				/>
			)}
		</div>
	);
}
