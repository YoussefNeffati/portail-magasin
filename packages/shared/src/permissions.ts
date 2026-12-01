import { z } from 'zod';

/**
 * Clés de permission (docs/03). Un droit par action, pas par écran. Les modules suivants
 * ajoutent leurs clés ici, avec leurs valeurs par défaut (migration de données).
 */
export const PERMISSIONS = {
  'di.create': 'Créer une demande d’intervention',
  'di.own': 'Suivre les demandes de son magasin',
  'di.view': 'Voir les demandes de son service',
  'di.qualify': 'Qualifier une demande (accepter, refuser, demander des précisions)',
  'di.edit': 'Compléter le dossier d’une demande',
  'di.reassign': 'Changer le service d’une demande',
  'pay.1': 'Validation du paiement, étape 1',
  'pay.2': 'Validation du paiement, étape 2',
  track: 'Suivi des interventions (stade uniquement)',
  'di.comment': 'Commenter une demande',
  stats: 'Analyses et statistiques',
  'inv.view': 'Voir l’inventaire du matériel',
  'inv.edit': 'Modifier l’inventaire du matériel',
  'presta.edit': 'Gérer les prestataires',
  'org.edit': 'Modifier l’organigramme',
  'finance.discrepancy.create': 'Déclarer un écart de caisse',
  'finance.discrepancy.view': 'Suivre les écarts de caisse',
  'finance.safefund.view': 'Consulter le fonds de coffre',
  'finance.safefund.edit': 'Gérer le fonds de coffre (référence, mouvements, archives)',
  'finance.audit.view': 'Consulter les audits de magasin',
  'finance.audit.create': 'Réaliser un audit de magasin',
  'finance.audit.model.edit': 'Modifier le modèle d’audit',
  'hr.sanction.create': 'Déposer une demande de sanction',
  'hr.sanction.view': 'Consulter le détail des demandes de sanction de son périmètre',
  'hr.sanction.process': 'Traiter les demandes de sanction (RH)',
  'hr.sanction.stats': 'Statistiques des demandes de sanction',
  'hr.inspection.declare': 'Déclarer une visite de l’inspection du travail',
  'hr.inspection.view': 'Consulter les visites de l’inspection du travail',
  'hr.inspection.process': 'Assurer le suivi RH des visites de l’inspection du travail',
  'legal.declare': 'Déclarer un contrôle, une TIAC ou un sinistre ; suivre ses déclarations',
  'legal.view': 'Consulter les dossiers juridiques de son périmètre',
  'legal.edit': 'Traiter les dossiers juridiques (statuts, montants, franchises)',
  'legal.analytics': 'Analyses juridiques',
  'content.edit': 'Modifier les contenus, documents et formations de son espace',
  'contacts.edit': 'Gérer l’annuaire des contacts (commun à tous les espaces)',
  'hr.requests.create': 'Demander une formation ou un recrutement',
  'hr.requests.process': 'Traiter les demandes de formation et de recrutement',
  admin: 'Administration du portail',
  'users.manage': 'Gérer les comptes et les droits',
  'users.manage.limited':
    'Gestion limitée des comptes (créer, désactiver, renouveler un code magasin, débloquer)',
} as const;

export type Permission = keyof typeof PERMISSIONS;
export const PERMISSION_KEYS = Object.keys(PERMISSIONS) as Permission[];
export const permissionSchema = z.enum(PERMISSION_KEYS as [Permission, ...Permission[]]);
