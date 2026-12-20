# Tâche planifiée : agent brief du matin

Quand : du lundi au samedi à 5 h 45 (heure de Paris). Agent : `brief`.

Mission : préparer le support de la réunion du matin (5 minutes, lu debout devant l'équipe).
Livrable : 1) résultats de la dernière journée saisie, par ligne, contre l'objectif de TRS ;
2) top 3 des problèmes avec leur cause probable ; 3) décisions à prendre aujourd'hui ;
4) point sécurité du jour. Propose au plus 3 actions nouvelles, seulement si un problème
n'est couvert par aucune action ouverte. Brouillon de mail : objet « Brief atelier du <date> ».

## Méthode commune

1. Lis les données du Copilote d'atelier avec les outils claude-artifacts (`db_get`, `db_list`), artifact `44e089ae-419d-429b-9c2c-e4cf444b0ad4` : le document `config/main`, puis les collections utiles (voir `agents/README.md` pour les champs).
2. Si la base est vide ou si aucune production n'a été saisie depuis 3 jours, ne rédige rien d'autre qu'un court livrable qui le signale, et arrête-toi là.
3. Calcule les indicateurs toi-même (TRS = disponibilité × performance × qualité). N'invente aucun chiffre.
4. Rédige le livrable en français, en texte brut, court, avec des titres simples et des tirets.
5. Dépose-le dans le Copilote avec `db_write` : un document dans la collection `runs`, id `auto-<agent>-<AAAAMMJJ>`, champs `{id, agent, date (ISO), text, proposals, source: "planifié"}`. Une proposition d'action a la forme `{id, what, who, due (AAAA-MM-JJ), domain, why, state: "new"}` : l'adjoint la validera dans l'onglet Agents IA. N'écris dans aucune autre collection.
6. Crée un **brouillon** Gmail (jamais un envoi) avec le livrable et le lien https://claude.ai/artifact/9WJd1NzHsk4PnuxLf696CK.
7. Termine par une ligne de compte rendu : ce qui a été déposé, ce qui manquait.
