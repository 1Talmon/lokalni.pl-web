/**
 * Komunikat błędu dla użytkownika. Błędy z API są już po polsku i przechodzą bez zmian; surowe błędy systemu,
 * sieci i SDK (Google, Facebook, Apple – po angielsku, techniczne) zamieniamy na zwykłe polskie zdanie.
 */
const NETWORK = /network request failed|failed to fetch|load failed|networkerror|timed? ?out|timeout|aborted|offline|internet connection|ECONN|ENOTFOUND/i;
const TECHNICAL = /\b(error|exception|undefined|null|NaN|unexpected|json|parse|token|status|failed|invalid|cannot|could not|unable|developer|sign[ -]?in|login|request|response|fetch|promise|object|function|module|native|code)\b|^[A-Z0-9_]{3,}$|\[object |=>|\{|\}/i;
const POLISH = /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]|\b(nie|się|jest|konto|hasło|kod|podaj|spróbuj|błąd|zaloguj|adres|wpisz|już)\b/i;

export const GENERIC_ERROR = 'Coś poszło nie tak. Spróbuj ponownie za chwilę.';
export const NETWORK_ERROR = 'Brak połączenia z internetem. Sprawdź połączenie i spróbuj ponownie.';

export function toUserMessage(message: string | null | undefined, fallback: string = GENERIC_ERROR): string {
    const m = (message ?? '').trim();
    if (!m) return '';
    if (NETWORK.test(m)) return NETWORK_ERROR;
    if (POLISH.test(m)) return m;
    if (TECHNICAL.test(m) || /^[ -~]+$/.test(m)) return fallback;
    return m;
}
