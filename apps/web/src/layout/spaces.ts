import type { ContentSpace, InterventionService, Permission } from '@portail/shared';

/**
 * Espaces du portail (navigation du prototype, version 6) : une barre latérale d'espaces, puis
 * des onglets en haut de chaque page de l'espace. Le front ne fait que masquer : chaque route
 * reste protégée par ses droits côté serveur et par `RequirePermission`.
 */
export type SpaceKey =
  'rh' | 'juridique' | 'technique' | 'informatique' | 'finance' | 'ressources' | 'acces';

export interface SpaceTab {
  to: string;
  label: string;
  /** Au moins un de ces droits ; vide : visible par toute personne connectée. */
  permissions: readonly Permission[];
  /** Réservé aux comptes magasin (true) ou au siège (false) ; absent : tous. */
  store?: boolean;
  /** Correspondance exacte du chemin (sinon : le chemin et ses sous-pages). */
  end?: boolean;
  /** Onglet mis en avant (urgence). */
  alert?: boolean;
  /** Onglet complémentaire : affiché seulement si un autre onglet de l'espace l'est. */
  secondary?: boolean;
}

export interface Space {
  key: SpaceKey;
  /** Libellé court (barre latérale, onglets du téléphone). */
  label: string;
  /** Nom complet (en-tête des onglets, accessibilité). */
  name: string;
  /** Description courte (accueil, « Mes espaces »). */
  description: string;
  tabs: readonly SpaceTab[];
}

const DI_VIEW: Permission[] = ['di.view', 'di.own', 'track'];

/** Espace des contenus éditoriaux (`?espace=`) correspondant à chaque espace de navigation. */
const CONTENT_SPACE_OF: Partial<Record<SpaceKey, ContentSpace>> = {
  rh: 'HR',
  juridique: 'LEGAL',
  technique: 'TECHNICAL',
  informatique: 'IT',
  finance: 'FINANCE',
};

/** Onglet « Procédures » d'un espace : les contenus de cet espace, lisibles par tous. */
const proceduresTab = (space: ContentSpace): SpaceTab => ({
  to: `/contenus?espace=${space}`,
  label: 'Procédures',
  permissions: [],
  secondary: true,
});

function interventionTabs(service: InterventionService): SpaceTab[] {
  return [
    {
      to: `/interventions/nouvelle?service=${service}`,
      label: 'Demande d’intervention',
      permissions: ['di.create'],
    },
    {
      to: `/interventions/panne-bloquante?service=${service}`,
      label: 'Panne bloquante',
      permissions: ['di.create'],
      alert: true,
    },
    { to: `/interventions?service=${service}`, label: 'Suivi des demandes', permissions: DI_VIEW },
    { to: '/interventions/analyses', label: 'Analyses', permissions: ['stats'] },
  ];
}

export const SPACES: readonly Space[] = [
  {
    key: 'rh',
    label: 'RH',
    name: 'RH',
    description: 'Demandes de sanction, inspection du travail, formations',
    tabs: [
      {
        to: '/rh/sanctions',
        label: 'Demandes de sanction',
        permissions: ['hr.sanction.view', 'hr.sanction.process'],
        end: true,
      },
      { to: '/rh/sanctions/statuts', label: 'Mes demandes', permissions: ['hr.sanction.create'] },
      {
        to: '/rh/sanctions/nouvelle',
        label: 'Nouvelle demande',
        permissions: ['hr.sanction.create'],
      },
      {
        to: '/rh/inspections',
        label: 'Inspection du travail',
        permissions: ['hr.inspection.view', 'hr.inspection.process'],
        end: true,
      },
      {
        to: '/rh/inspections/nouvelle',
        label: 'Déclarer une visite',
        permissions: ['hr.inspection.declare'],
      },
      { to: '/rh/statistiques', label: 'Statistiques', permissions: ['hr.sanction.stats'] },
      proceduresTab('HR'),
    ],
  },
  {
    key: 'juridique',
    label: 'Juridique',
    name: 'Juridique',
    description: 'Contrôles DDPP, commission de sécurité, sinistres, TIAC',
    tabs: [
      { to: '/juridique/declarer', label: 'Déclarer', permissions: ['legal.declare'] },
      {
        to: '/juridique/mes-declarations',
        label: 'Mes déclarations',
        permissions: ['legal.declare'],
      },
      {
        to: '/juridique/dossiers',
        label: 'Suivi des dossiers',
        permissions: ['legal.view', 'legal.edit'],
      },
      { to: '/juridique/analyses', label: 'Analyses', permissions: ['legal.analytics'] },
      {
        to: '/juridique/commission-securite',
        label: 'Commission de sécurité',
        permissions: ['legal.declare', 'legal.view', 'legal.edit', 'legal.analytics'],
      },
      proceduresTab('LEGAL'),
    ],
  },
  {
    key: 'technique',
    label: 'Technique',
    name: 'Technique',
    description: 'Pannes, travaux, maintenance, prestataires',
    tabs: [
      ...interventionTabs('TECHNICAL'),
      {
        to: '/referentiels/prestataires',
        label: 'Prestataires',
        permissions: ['presta.edit', 'di.view'],
      },
      { to: '/referentiels/inventaire', label: 'Inventaire', permissions: ['inv.view'] },
      proceduresTab('TECHNICAL'),
    ],
  },
  {
    key: 'informatique',
    label: 'Informatique',
    name: 'Informatique',
    description: 'Caisses, postes, réseau',
    tabs: [...interventionTabs('IT'), proceduresTab('IT')],
  },
  {
    key: 'finance',
    label: 'Flux financier',
    name: 'Flux financier',
    description: 'Écarts de caisse, fonds de coffre, audits',
    tabs: [
      {
        to: '/finance/ecarts',
        label: 'Écarts de caisse',
        permissions: ['finance.discrepancy.view'],
        end: true,
      },
      {
        to: '/finance/ecarts/nouveau',
        label: 'Déclarer un écart',
        permissions: ['finance.discrepancy.create'],
        store: true,
      },
      { to: '/finance/fonds', label: 'Fonds de coffre', permissions: ['finance.safefund.view'] },
      { to: '/finance/audits', label: 'Audits', permissions: ['finance.audit.view'], end: true },
      {
        to: '/finance/audits/modele',
        label: 'Modèle d’audit',
        permissions: ['finance.audit.model.edit'],
      },
      proceduresTab('FINANCE'),
    ],
  },
  {
    key: 'ressources',
    label: 'Documents',
    name: 'Documents et ressources',
    description: 'Procédures, documents, formations, contacts, calendrier',
    tabs: [
      { to: '/contenus', label: 'Procédures', permissions: [] },
      { to: '/documentation', label: 'Documents', permissions: [] },
      { to: '/formations', label: 'Formations', permissions: [] },
      { to: '/contacts-utiles', label: 'Contacts', permissions: [] },
      { to: '/calendrier', label: 'Calendrier', permissions: [] },
      { to: '/tableau-de-bord', label: 'Tableau de bord', permissions: [] },
    ],
  },
  {
    key: 'acces',
    label: 'Mon accès',
    name: 'Mon accès',
    description: 'Mon compte, comptes, référentiels, paramètres',
    tabs: [
      { to: '/profil', label: 'Mon compte', permissions: [], end: true },
      {
        to: '/admin/utilisateurs',
        label: 'Comptes',
        permissions: ['users.manage', 'users.manage.limited'],
      },
      { to: '/referentiels', label: 'Référentiels', permissions: [] },
      { to: '/admin/journal', label: 'Journal', permissions: ['admin'] },
      { to: '/admin/parametres/interventions', label: 'Paramètres', permissions: ['admin'] },
      { to: '/admin/parametres/finance', label: 'Paramètres finance', permissions: ['admin'] },
      { to: '/admin/parametres/rh', label: 'Paramètres RH', permissions: ['admin'] },
      { to: '/admin/rh/droits', label: 'Droits RH', permissions: ['admin'] },
      { to: '/admin/parametres/juridique', label: 'Paramètres juridiques', permissions: ['admin'] },
      {
        to: '/admin/parametres/notifications',
        label: 'Paramètres notifications',
        permissions: ['admin'],
      },
    ],
  },
];

/** Espaces de la barre latérale, dans l'ordre (Mon accès est rangé en bas). */
export const RAIL_SPACES: readonly SpaceKey[] = [
  'rh',
  'juridique',
  'technique',
  'informatique',
  'finance',
  'ressources',
];

export const spaceOf = (key: SpaceKey): Space => {
  const space = SPACES.find((item) => item.key === key);
  if (!space) throw new Error(`Espace inconnu : ${key}`);
  return space;
};

const SERVICE_MEMORY = 'portail.dernier-service';

/** Service d'intervention retenu pour les pages sans paramètre (détail d'une demande). */
export function rememberedService(): InterventionService {
  try {
    return sessionStorage.getItem(SERVICE_MEMORY) === 'IT' ? 'IT' : 'TECHNICAL';
  } catch {
    return 'TECHNICAL';
  }
}

export function rememberService(service: InterventionService): void {
  try {
    sessionStorage.setItem(SERVICE_MEMORY, service);
  } catch {
    // Stockage indisponible (navigation privée) : on garde la valeur par défaut.
  }
}

/** Espace d'une adresse du portail ; null pour l'accueil et les pages hors espace. */
export function spaceForPath(pathname: string, search: string): SpaceKey | null {
  const first = pathname.split('/')[1] ?? '';
  if (first === 'rh') return 'rh';
  if (first === 'juridique') return 'juridique';
  if (first === 'finance') return 'finance';
  if (first === 'interventions') {
    const service = new URLSearchParams(search).get('service');
    if (service === 'IT') return 'informatique';
    if (service === 'TECHNICAL') return 'technique';
    return rememberedService() === 'IT' ? 'informatique' : 'technique';
  }
  if (
    pathname.startsWith('/referentiels/prestataires') ||
    pathname.startsWith('/referentiels/inventaire')
  )
    return 'technique';
  if (first === 'contenus') {
    // Liste filtrée (`?espace=HR`) ou page d'un espace (`/contenus/HR/embauche`).
    const espace = new URLSearchParams(search).get('espace') ?? pathname.split('/')[2];
    const key = Object.entries(CONTENT_SPACE_OF).find(([, space]) => space === espace)?.[0];
    if (key) return key as SpaceKey;
  }
  if (
    [
      'contenus',
      'documentation',
      'formations',
      'contacts-utiles',
      'calendrier',
      'tableau-de-bord',
    ].includes(first)
  )
    return 'ressources';
  if (['profil', 'admin', 'referentiels'].includes(first)) return 'acces';
  return null;
}
