import { AxiosError } from 'axios';

// Toutes les erreurs de l'API suivent un format unique. Le `message` est parfois
// un tableau (erreurs de validation champ par champ).
export function extraireMessage(e: unknown): string {
  const reponse = (e as AxiosError<{ message?: string | string[]; code?: string }>).response;
  const m = reponse?.data?.message;
  // 429 : le blocage de connexion (CONNEXION_BLOQUEE, 5 échecs en 15 min) porte
  // un message clair à afficher tel quel ; les autres 429 (limiteur global)
  // renvoient un texte technique en anglais, remplacé par le nôtre.
  if (reponse?.status === 429 && reponse.data?.code !== 'CONNEXION_BLOQUEE') {
    return 'Trop de tentatives. Réessayez dans une minute.';
  }
  if (Array.isArray(m)) return m[0];
  if (m) return m;
  if (reponse?.status === 429) return 'Trop de tentatives. Réessayez dans une minute.';
  return 'Une erreur est survenue. Réessayez.';
}
