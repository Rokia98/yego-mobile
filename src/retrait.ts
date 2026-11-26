import type { CompagnieBref, Reservation } from './api/types';

// Compagnies « non digitalisées » : le voyageur paie dans l'app puis retire un
// billet papier au guichet avec un code de retrait (6 caractères). Ni choix de
// siège, ni QR. Tout le reste du parcours (recherche, paiement) est commun.

export function compagnieNonDigitale(c: Pick<CompagnieBref, 'modeIntegration'> | null | undefined): boolean {
  return c?.modeIntegration === 'non_digital';
}

// Une réservation se retire au guichet si l'API a émis un code, ou si sa
// compagnie est non digitalisée (code pas encore émis : paiement en cours).
export function reservationAuGuichet(r: Reservation | null | undefined): boolean {
  if (!r) return false;
  return r.codeRetrait != null || compagnieNonDigitale(r.depart?.trajet?.compagnie);
}

// « K7M2QX » → « K7M 2QX » : plus facile à lire à voix haute au guichet.
export function formatCodeRetrait(code: string): string {
  return code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : code;
}
