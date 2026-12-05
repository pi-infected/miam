# Miam

<img src="extension/icons/miam-128.png" alt="Logo Miam" width="72">


Extension Chrome ou Chromium et serveur MCP local. Miam cherche les offres anti-gaspi chez Willy, La Fourche, My American Shop, Les Saisons, Roger de Lille, Official Vegan Shop et Candy Douceur. Il compare les prix avec des relevés indépendants et prépare les paniers Willy, My American Shop et Les Saisons dans ton profil Chrome. Miam utilise le protocole MCP et fonctionne avec les clients locaux compatibles stdio.

## Installer

Utilise Node.js 20 ou plus récent et Chrome ou Chromium 116 ou plus récent sur la même machine que le client MCP.

1. Depuis le dossier Miam, installe les dépendances, puis affiche le code d’association.

   ```sh
   npm ci
   node miam.mjs associer
   ```

2. Ouvre `chrome://extensions`, active le **Mode développeur**, clique sur **Charger l’extension non empaquetée** et sélectionne le sous-dossier `extension`. Tu peux aussi télécharger et décompresser le ZIP de la [dernière version](https://github.com/pi-infected/miam/releases/latest), puis sélectionner le dossier qui contient directement `manifest.json`.
3. Clique sur l’icône Miam dans le menu des extensions et colle le code dans la page Miam. Renseigne ton adresse de livraison dans la même page. Après l’association et l’enregistrement de l’adresse, tu peux fermer la page. Miam fonctionne en arrière-plan tant que Chrome est ouvert. Pour utiliser un compte Willy, connecte-toi sur la boutique dans ce même profil Chrome.

## Connecter un agent IA

Dans ton client MCP, ajoute un serveur local nommé `miam` avec le transport **stdio**, le chemin absolu de Node.js comme commande et celui de `miam.mjs` comme unique argument. Dans le terminal, `command -v node` (macOS et Linux) ou `(Get-Command node).Source` (PowerShell) donne le chemin de Node.

Une seule instance du serveur Miam peut utiliser le port local `32147`. Quitte le client qui l’utilise avant de passer à un autre. Quand la page de l’extension affiche **Agent connecté**, demande à ton agent d’appeler `lister_boutiques` pour vérifier la connexion.

### Claude Desktop

Ouvre **Paramètres → Développeur → Modifier la configuration** pour ouvrir `claude_desktop_config.json`. Ajoute la clé `miam` à `mcpServers` en utilisant cet exemple et en conservant les autres serveurs. [Guide MCP pour Claude Desktop](https://modelcontextprotocol.io/docs/develop/connect-local-servers)

```json
{
  "mcpServers": {
    "miam": {
      "command": "/chemin/vers/node",
      "args": ["/chemin/vers/miam/miam.mjs"]
    }
  }
}
```

Sous Windows, double les antislashs dans les chemins JSON, comme dans `"C:\\Program Files\\nodejs\\node.exe"`. Quitte complètement Claude Desktop, relance-le et vérifie que Miam apparaît dans les connecteurs de la zone de saisie.

### Claude Code

Depuis le dossier Miam, dans un shell macOS ou Linux, enregistre le serveur pour ton compte utilisateur. Démarre Claude Code et vérifie la connexion avec `/mcp`. Sous Windows, remplace les deux expressions de chemin de la commande par les chemins absolus entre guillemets. [Guide MCP de Claude Code](https://code.claude.com/docs/en/mcp)

```sh
claude mcp add --transport stdio --scope user miam -- "$(command -v node)" "$PWD/miam.mjs"
```

### Codex

Depuis le dossier Miam, enregistre le serveur avec cette commande dans un shell macOS ou Linux, puis démarre une nouvelle session.

```sh
codex mcp add miam -- "$(command -v node)" "$PWD/miam.mjs"
```

### Autres clients MCP

Si le client accepte une configuration avec `mcpServers`, reprends l’exemple JSON de Claude Desktop. S’il propose une interface de configuration, renseigne le transport `stdio`, la commande et l’argument décrits ci-dessus. Il doit pouvoir lancer un processus local sur la machine où tourne Chrome.

## Demander un panier

> Cherche des pâtes, des conserves et du chocolat livrés à mon adresse. Garde les articles avec les meilleurs prix au kilo quand ils sont affichés, prépare un panier pour 35 € maximum livraison comprise et donne-moi le lien.

- `lister_boutiques` donne les conditions de livraison et les fonctions de panier disponibles par enseigne. La Fourche exige une adhésion et affiche un minimum de commande de 49 €. Son panier se compose sur son site. [Livraison La Fourche](https://lafourche.fr/lp/livraison)
- `lister_rayons` relève les catégories et sous-catégories dans les menus marchands. Par défaut, il relève toutes les boutiques et groupe les rayons par enseigne. Il accepte aussi les mêmes paramètres de boutique que la recherche.
- Official Vegan Shop propose des produits frais et d’épicerie avec livraison à domicile à partir de 7,90 €. Candy Douceur propose des snacks et boissons à date courte ou dépassée et calcule son tarif par transporteur. Les paniers de ces boutiques se composent sur leurs sites. [Livraison Official Vegan Shop](https://www.officialveganshop.com/content/1-livraison) · [Livraison Candy Douceur](https://candydouceur.fr/policies/shipping-policy)
- `chercher_offres` interroge toutes les boutiques par défaut, comme avec `boutiques: "toutes"`. Tu peux aussi sélectionner une boutique avec `boutique` ou plusieurs avec `boutiques`. Les résultats restent groupés et la limite s’applique à chaque boutique. Pour cibler un rayon, indique une boutique et l’identifiant du rayon. Pour les rayons ordinaires, Miam vérifie que les offres figurent dans les pages anti-gaspi parcourues ou sont marquées anti-gaspi par La Fourche.
- Une liste `recherche: ["pâtes | riz", "lentilles | haricots", "thon | sardines"]` donne un résultat par groupe. Les groupes partagent les mêmes lectures du catalogue. `categorie` accepte aussi une liste pour une boutique. Active `inclurePanier` pour voir le panier actuel dans la réponse.
- `lister_packs` utilise les mêmes paramètres de boutique pour trouver les lots, packs, paniers, colis et assortiments reconnaissables dans leur nom. Il indique les pages parcourues. Pour les grands catalogues, utilise `page` et `nombrePages` pour poursuivre le parcours.
- `consulter_fiches` lit les descriptions et les codes-barres publiés. Chez Willy, il lit aussi les rubriques de composition et d’allergènes.
- `comparer_prix` consulte les relevés hors promotion pour le même code-barres dans Open Prices. Il renvoie le prix le plus bas parmi les derniers relevés disponibles par magasin des grandes enseignes, en France et dans un rayon de 25 km autour de la commune enregistrée. Le résultat indique le magasin, la date, la source et si toutes les pages de relevés ont pu être parcourues. [Open Prices](https://prices.openfoodfacts.org/)
- Envoie jusqu’à six références à `comparer_prix` dans `ids` ou `codesBarres`. Les offres avec le même GTIN partagent les relevés. `inclureFiches` joint les fiches que Miam a ouvertes pour identifier les produits.
- `lire_panier` indique les quantités, le sous-total et les frais à domicile estimés du panier Willy, My American Shop ou Les Saisons. Chez Roger de Lille, le panier et le tarif, qui dépend du poids du colis, se vérifient sur la boutique. [Livraison Roger de Lille](https://rogerdelille.com/content/1-livraison)
- `preparer_panier` vérifie les prix et la disponibilité des offres trouvées dans les 15 dernières minutes, puis ajoute les quantités si le budget estimé le permet. Prépare un panier par boutique. Les montants sont en centimes. Si la réponse est indéterminée, lis le panier avant de recommencer.

Le calcul avant ajout utilise le barème publié par la boutique. Pour le panier constitué, Miam demande au marchand le tarif à domicile pour l’adresse enregistrée. Si la demande échoue, Miam affiche le barème public. Si le marchand ne renvoie aucune option à domicile, Miam le signale. Le prix final et le créneau se vérifient avec ton adresse dans le parcours de commande. [Tarifs Willy](https://willyantigaspi.fr/pages/livraison) · [FAQ My American Shop](https://www.myamericanshop.com/pages/faq) · [Livraison Les Saisons](https://lessaisons.shop/pages/livraison)

## Guide pour l’agent

L’agent découvre les schémas avec `tools/list`. Dès l’initialisation, le serveur MCP fournit aussi les instructions principales. Les codes boutique sont `willy`, `fourche`, `mas`, `saisons`, `roger`, `vegan` et `candy`. La préparation automatique du panier est disponible pour `willy`, `mas` et `saisons`.

Pour constituer un panier en trois appels, utilise les identifiants réels rendus par la recherche dans ces exemples.

1. **`chercher_offres`** regroupe les besoins et inclut le panier existant.

   ```json
   {
     "boutique": "willy",
     "categorie": ["sale", "sucre", "boissons"],
     "recherche": ["spaghetti | riz", "lentilles | haricots blancs", "thon | sardines", "muesli | compote"],
     "nombrePages": 4,
     "limite": 4,
     "inclurePanier": true
   }
   ```

   Une liste de recherches donne `recherches`, avec des `offres` et un `nombreCorrespondances` par groupe. Une recherche au singulier donne `offres` directement. Avec plusieurs boutiques ou sans sélection, les résultats sont dans `resultats`, avec un groupe par enseigne. Consulte `pagesIndisponibles` et les erreurs par boutique avant de conclure à l’absence d’une offre.

2. **`comparer_prix`** vérifie la sélection dans Open Prices.

   ```json
   {
     "ids": ["willy-remplacer1", "willy-remplacer2"],
     "joursMax": 180,
     "inclureFiches": true
   }
   ```

   Chaque résultat indique ses minima, les preuves disponibles et sa date de relevé. Une comparaison correspond au même code-barres et au même format. Si un résultat fournit un `motif` ou aucun relevé, présente la remise comme une remise affichée par le marchand.

3. **`preparer_panier`** ajoute les articles à la boutique choisie.

   ```json
   {
     "boutique": "willy",
     "budgetTotalCentimes": 4500,
     "articles": [
       { "id": "willy-remplacer1", "quantite": 2, "prixMaxUnitaireCentimes": 157 },
       { "id": "willy-remplacer2", "quantite": 1, "prixMaxUnitaireCentimes": 274 }
     ]
   }
   ```

   Les montants sont en centimes d’euro. Le budget inclut le panier existant et la livraison estimée. En cas d’`ajout_confirme`, donne `panier.url` et le total livré lorsqu’il est disponible. Si `budgetDepasse` est vrai ou si le tarif à domicile est inconnu, signale-le. Si l’état vaut `a_verifier` ou `indetermine`, appelle `lire_panier` avant tout nouvel ajout. Sur le site de la boutique, l’utilisateur choisit son créneau et paie.

## Session et données

Les requêtes vers les boutiques passent par Chrome avec la session de ce profil. L’adresse est mémorisée dans le profil Chrome. Miam la transmet à la boutique pour demander un tarif de livraison. Pour les comparaisons locales, l’API Géo reçoit la commune et le code postal. Open Prices reçoit le code-barres et les coordonnées publiques du centre de la commune. Le serveur MCP reçoit les résultats des opérations sur le catalogue et le panier. Le code d’association est conservé dans le profil Chrome et dans `~/.config/miam/pairing` (ou sous `XDG_CONFIG_HOME`). Le bouton **Dissocier** retire le code du profil Chrome.

## Développer et empaqueter

```sh
npm ci
npm test
npm run package:extension
```

La commande régénère le parseur HTML embarqué et crée `dist/miam-chrome-0.1.0.zip` avec le manifeste à la racine. Elle utilise la version indiquée dans le manifeste.
