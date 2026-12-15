import { Html } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useI18n } from '@shared/i18n';
import { useRef } from 'react';
import type { Game } from '../model/simulation';

export function WeaponNotice({ game }: { game: Game }) {
	const { t } = useI18n();
	const ref = useRef<HTMLOutputElement>(null);
	useFrame(() => {
		const notice = game.weaponNotice,
			element = ref.current;
		if (!element) return;
		element.hidden =
			!notice || game.time >= notice.until || game.weapon.selectedWeapon !== notice.weapon;
		if (notice && notice.fuse === undefined) element.textContent = t(notice.weapon);
		else if (notice?.weapon === 'sheep')
			element.textContent = `${t('sheep')}, ${notice.fuse} ${t('seconds')}`;
		else if (notice?.weapon === 'grenade')
			element.textContent = `${t('grenade')}, ${notice.fuse} ${t('seconds')}, ${t('minBounce')}`;
	});
	return (
		<Html
			fullscreen
			calculatePosition={(_, __, size) => [size.width / 2, size.height / 2]}
			zIndexRange={[30, 30]}
			style={{ pointerEvents: 'none' }}
		>
			<output
				ref={ref}
				hidden
				data-testid='weapon-notice'
				style={{
					position: 'absolute',
					top: 'calc(8 * var(--ui-unit))',
					left: '50%',
					transform: 'translateX(-50%)',
					whiteSpace: 'nowrap',
					color: '#fff',
					background: '#08080c',
					border: 'var(--ui-unit) solid #a6a6b1',
					boxShadow: '0 0 0 var(--ui-unit) #292933',
					borderRadius: 'calc(4 * var(--ui-unit))',
					padding: 'var(--ui-unit) calc(2 * var(--ui-unit))',
					font: 'bold calc(13.5 * var(--ui-unit)) Arial, Helvetica, sans-serif',
				}}
			/>
		</Html>
	);
}
