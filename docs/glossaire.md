# Glossaire métier

| Terme | Sens | Nom dans le code |
|---|---|---|
| Gescode | Code numérique unique d'un magasin | `store.gescode` |
| Enseigne | Franprix ou Monop' | `store.banner` (`FRANPRIX`, `MONOP`) |
| MR | Manager régional : suit un groupe de magasins | `RegionalManager` |
| DR | Directeur régional : encadre des MR (côté Monop', un directeur d'exploitation) | `RegionalDirector` |
| Siège | Services centraux : RH, juridique, technique, informatique, finance | rôle `HQ_*` |
| DI | Demande d'intervention (technique ou informatique) | `InterventionRequest` |
| Brique | Espace fonctionnel du portail (RH, Juridique, Technique, Informatique, Flux financier) | `Space` |
| Pré-demande | DI créée par un magasin, pas encore qualifiée par le siège | statut `NEW`, `TO_CLARIFY`, `REFUSED` |
| Qualification | Décision du siège sur une pré-demande : acceptée, refusée, à préciser | `qualification` |
| Prestataire | Entreprise qui intervient (maintenance, froid, informatique…) | `Provider` |
| Bon d'intervention | Document PDF et mail envoyés au prestataire | `WorkOrder` |
| Écart de caisse | Différence entre caisse théorique et réelle, déclarée par le magasin | `CashDiscrepancy` |
| Fonds de coffre (FDC) | Montant d'espèces de référence conservé en magasin | `SafeFund` |
| SCO | Caisses en libre-service | |
| Audit financier | Contrôle d'un magasin avec grille de conformité et plans d'action | `FinanceAudit` |
| Demande de sanction | Demande RH disciplinaire faite par un magasin ou un MR | `DisciplinaryRequest` |
| CRH | Chargé(e) RH rattaché(e) à un magasin | `HrOfficer` |
| Inspection du travail | Visite d'un inspecteur déclarée à la RH | `LaborInspectionVisit` |
| DDPP | Contrôle hygiène / consommation (aussi DGCCRF, vétérinaires) | `HygieneInspection` |
| TIAC | Toxi-infection alimentaire collective | `FoodPoisoningReport` |
| Sinistre | Dommage déclaré pour l'assurance (froid, dégât des eaux, vol, corporel…) | `InsuranceClaim` |
| DUERP | Document unique d'évaluation des risques professionnels, un par magasin | `Document` (type `DUERP`) |
| AT | Accident du travail ou de trajet | |
| mySilae / Silae | Logiciel de paie et de planning utilisé par la RH (liens externes, pas d'intégration prévue) | |
| Holding | Entité juridique portant un magasin (ex. SMD côté Monop', FZCO côté Franprix) | `store.legalEntity` |
| Accès réservé | Profils autres que « magasin » : siège, MR/DR, direction, admin | |
