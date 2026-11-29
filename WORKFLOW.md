# CoverShell · Workflow des opérations

Les commandes Shopify et manuelles commencent à confirmer. Kaoutar confirme d’abord le client. Le design de la commande est utilisé automatiquement : une correspondance unique et exacte dans le catalogue fournit sa référence, sinon le nom du design fournit une identité stable. Aucune liste Artwork n’est demandée en confirmation ou en production. Les commandes manuelles peuvent contenir plusieurs produits et leur canal est conservé.

La référence Shopify est conservée telle que reçue. Les commandes WhatsApp et de vente directe utilisent les préfixes WA- et VD- et un compteur commun indépendant de Shopify, qui ne recule pas après suppression. Le téléphone est obligatoire à la saisie manuelle, importé lorsqu'il est fourni par Shopify et modifiable dans les détails de la commande.

Le propriétaire peut supprimer une commande du suivi puis annuler cette suppression. La fiche et ses mouvements de stock et d'espèces sont conservés en base pour maintenir l'historique ; la suppression ne modifie pas ces mouvements. Une commande Shopify supprimée reste reconnue à l'import et ne réapparaît pas.

Kaoutar réserve les unités finies correspondant exactement à la référence, au modèle et au type ; le reste est fabriqué. Le lancement identifie et consomme automatiquement les pochettes vierges du modèle et du type commandés, vérifiées par Kaoutar ou Saad. Les noms des articles de stock doivent inclure le modèle, par exemple « Pochette vierge iPhone 13 Pro ». Le champ Type précise 2D ou 3D et la production utilise ce choix. Les anciens articles sans champ Type restent reconnus si leur nom indique un seul type sans ambiguïté ; sinon ils doivent être précisés dans Stock. Un défaut de contrôle qualité déclenche une reprise et une nouvelle consommation de vierges, sans consommer de nouveau les produits déjà conformes. Le contrôle final est réalisé par Kaoutar.

L'emballage utilise une recette configurable de cinq articles de stock distincts : carton, bulle, carte, sticker par pochette, puis sachet e-commerce par commande multiple. Les déductions sont atomiques et bloquées si le stock est insuffisant.

Ayman confirme la disponibilité du livreur (Saad, Wael, Ayman, Simo ou Amine), lui attribue la commande et enregistre la remise du colis. Ayman est le seul responsable habilité dans le workflow à valider le résultat de livraison, quel que soit le livreur assigné. Le livreur assigné reste conservé pour le suivi des espèces et des retours. La livraison acceptée enregistre les espèces encaissées. Ayman saisit ensuite les espèces effectivement reçues, avec motif pour tout écart. Les écarts sont conservés, ils ne sont pas effacés par la clôture.

Les refus, non-livraisons et annulations après fabrication déclenchent le circuit de retour. Ayman confirme la réception physique et contrôle chaque pochette : revendable ou perte. Les pochettes revendables restent dans l'état `awaiting_storage` et ne figurent pas dans le stock disponible. Kaoutar confirme leur réception et leur rangement avec emplacement ; elles deviennent alors disponibles pour une nouvelle réservation. Les pochettes non revendables sont conservées comme pertes.

Chaque action garde le responsable choisi, le compte de session et l'horodatage. La sélection du responsable est une déclaration opérationnelle ; elle ne constitue pas une attribution de droits par compte. L'accès au site reste contrôlé par son partage existant. L'interface affiche les 200 dernières opérations, tandis que l'historique complet est conservé en base.

Les changements de workflow, de réservation et de consommables sont réalisés dans un batch D1 atomique. Une garde de révision et des gardes de disponibilité provoquent un rollback sur conflit. Les anciennes commandes conservent leur étape opérationnelle ; aucune consommation passée n'est inventée.

## Initialisation

1. Dans Stock, ajouter les pochettes vierges et les cinq articles d'emballage avec leurs quantités réelles.
2. Créer les références artwork avec leurs fichiers et templates.
3. Déclarer les pochettes finies déjà présentes et leur emplacement.
4. Configurer la recette d'emballage (quantités réelles, notamment stickers).
5. Dans Commandes, sélectionner une fiche et suivre les actions de son étape.

La synchronisation Shopify existante est conservée : le relais reçoit les webhooks, la plateforme importe sa file lors de l'actualisation des données. Cette mise à jour n'installe pas de sauvegarde Google Sheets.

## Validation

`node node_modules/typescript/bin/tsc --noEmit`

`npm run build`

`python tests/workflow.integration.py`

Le test démarre le Worker construit sur une base D1 locale jetable et vérifie la confirmation, les réservations concurrentes, les reprises, les décomptes atomiques d'emballage, les rôles, le COD, les retours et les pertes. Il vérifie aussi les références manuelles concurrentes, le téléphone et l'import Shopify, ainsi que la suppression et sa restauration. Aucun test ne crée de commande en production.

Les files de travail affichent uniquement leur étape active. Après une action réussie, la fiche suit automatiquement sa prochaine fenêtre (Commandes → Production → Emballage → Livraison, ou Retours). Les commandes clôturées ou annulées quittent les files actives et restent dans le tableau général des commandes. Une action échouée ne déplace pas la commande.

Production affiche les pochettes à produire, en production et produites (après contrôle conforme). Emballage affiche les commandes à emballer, en emballage et emballées encore prêtes à attribuer au livreur. Commencer l’emballage ne consomme pas de stock ; terminer l’emballage décompte les consommables et fait passer la commande à Livraison.

Wael (tazzitwael@gmail.com) et le propriétaire peuvent supprimer une charge dans Finances. La charge est retirée des totaux et conservée en base avec une date de suppression et une trace dans l’historique. Le bloc des motifs utilise la liste d’exclusion dashboard_hidden_reason_references ; VD-0003 est masquée dans ce bloc sans modifier la commande.

Chaque nouvelle charge exige une date d’opération distincte de sa date de saisie. Les anciennes charges sans date sont signalées « à renseigner ». Wael et le propriétaire peuvent modifier le libellé, la catégorie, le montant et la date d’opération ; l’historique conserve les valeurs avant/après, le compte et l’heure. Une révision empêche d’écraser une correction concurrente ou de modifier une charge supprimée.

Trésorerie : solde initial de 29 DH enregistré une seule fois au 30/10/2026. Le solde indicatif additionne le solde initial et les espèces réellement reçues par Ayman, puis déduit les charges actives. « Encaissement en cours » totalise les espèces encaissées par les livreurs moins les remises reçues (minimum zéro par commande), avec détail par livreur. Un écart restant dû continue à apparaître après clôture. Les mouvements financiers d’une commande archivée restent inclus dans la trésorerie.

À la demande de Saad, les anciennes commandes supprimées VD-0001 et VD-0002 sont exclues de la trésorerie par le champ finance_excluded_at. Leurs encaissements ne figurent plus dans le solde, les espèces reçues ni les montants restant chez les livreurs. Une trace de cette correction est conservée. Les autres commandes archivées conservent leurs mouvements financiers.

Apports des associés : registre séparé en bas de Finances, avec nom d’opération, date d’opération, catégorie libre et montant. Wael et le propriétaire peuvent ajouter, modifier et supprimer une entrée. Les entrées et leur historique sont enregistrés dans associate_contributions et associate_contribution_events. Aucun apport ne participe à un calcul financier, aux charges, aux ventes ou aux encaissements ; les apports ne modifient aucun indicateur financier général.

Le stock fini initial propose les produits publiés de covershell.store et leurs collections réelles. Le catalogue est relu depuis la boutique, avec cache de 60 secondes, et les listes sont paginées. Chaque unité conserve l’identifiant et le nom du produit et de sa collection ; sa correspondance avec les commandes utilise le nom du design, le modèle et le type. Les anciennes unités restent conservées.

Apports : le nom d’opération est limité à Wael, Saad et Ayman. La catégorie reste un texte libre. Un champ indépendant indique Débit ou Crédit, sans effet sur les calculs. Les anciennes entrées conservent leurs données ; le sens absent est affiché « À préciser » et doit être choisi lors d’une modification.

Trois cartes affichent l’apport net de Wael, Saad et Ayman : crédits moins débits, avec les deux montants détaillés. Ces totaux sont propres au registre des associés et n’entrent dans aucun calcul financier général. Les entrées sans nom canonique ou sans sens sont signalées et exclues de ces totaux jusqu’à correction.

Suivi simplifié (nouvelles commandes uniquement, tracking_version=2) : reçue, confirmation puis production, produite prête à livrer, livrée avec espèces à remettre, remise reçue puis clôturée. Saad, Ayman et Wael ont les mêmes droits opérationnels, vérifiés par le compte connecté. Les anciennes commandes restent en lecture seule, sans migration des états, montants ou historiques. La finance et ses formules sont inchangées. Le stock est décompté uniquement lors d’une validation explicite de production future.
