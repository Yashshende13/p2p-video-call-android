import type {Tone} from '../state/selectors';
import type {Theme} from '../theme';

export function toneColor(theme: Theme, tone: Tone): string {
  switch (tone) {
    case 'success':
      return theme.success;
    case 'warning':
      return theme.warning;
    case 'danger':
      return theme.danger;
    case 'info':
      return theme.info;
    default:
      return theme.textMuted;
  }
}
