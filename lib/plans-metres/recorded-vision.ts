// Captured on 2026-12-04 from these two synthetic fixtures. Match the bytes before display.
export const recordedVisionBySha256: Record<string, {
  model: string;
  observations: { kind: string; text: string; zone: number[] }[];
  questions: string[];
}> = {
  "7058d037a3565a7f6ea8a94e8d971675137c698401cbd2099dc232d87f26b590": {
    "model": "gpt-6.2-sol",
    "observations": [
      {
        "kind": "document",
        "text": "Titre : « PLAN NUMERISE / MAISON TEMOIN ».",
        "zone": [
          0.036,
          0.047,
          0.31,
          0.066
        ]
      },
      {
        "kind": "room",
        "text": "Une pièce rectangulaire est représentée, avec le libellé « SEJOUR ».",
        "zone": [
          0.134,
          0.23,
          0.553,
          0.721
        ]
      },
      {
        "kind": "dimension",
        "text": "Cote écrite « 6,00 m » au-dessus du côté horizontal.",
        "zone": [
          0.264,
          0.178,
          0.318,
          0.2
        ]
      },
      {
        "kind": "dimension",
        "text": "Cote écrite « 5,00 m » à gauche du côté vertical.",
        "zone": [
          0.057,
          0.461,
          0.11,
          0.484
        ]
      },
      {
        "kind": "wall",
        "text": "Quatre côtés en trait épais continu délimitent le séjour. Leur nature et leur épaisseur ne sont pas indiquées.",
        "zone": [
          0.128,
          0.222,
          0.559,
          0.73
        ]
      },
      {
        "kind": "ambiguity",
        "text": "Aucun symbole de porte ou de fenêtre n’est visible sur le contour ; cela ne confirme pas l’absence d’ouvertures.",
        "zone": [
          0.128,
          0.222,
          0.559,
          0.73
        ]
      },
      {
        "kind": "ambiguity",
        "text": "Les cotes sont écrites sans lignes d’attache : la référence de mesure (nu intérieur, nu extérieur ou axe) n’est pas précisée.",
        "zone": [
          0.057,
          0.178,
          0.559,
          0.73
        ]
      },
      {
        "kind": "scale",
        "text": "Aucune échelle graphique ou numérique n’est visible sur la page.",
        "zone": [
          0,
          0,
          1,
          1
        ]
      }
    ],
    "questions": [
      "À quels nus ou axes se rapportent les cotes « 6,00 m » et « 5,00 m » ?",
      "Quelle est la nature et l’épaisseur des parois sur chacun des quatre côtés ?",
      "Quelle est la hauteur sous plafond du séjour ?",
      "Y a-t-il des portes ou fenêtres à prendre en compte et, si oui, où sont-elles et quelles sont leurs dimensions ?"
    ]
  },
  "4066fea2ca25ac58466591e34abf65ffd80aee15f72cfa8e09d1a8b43542697f": {
    "model": "gpt-6.2-sol",
    "observations": [
      {
        "kind": "document",
        "text": "MAISON INDIVIDUELLE PLAIN-PIED — TYPE : PLAN DE NIVEAU | PLAN N° A-101 | REVISION B | NIVEAU : RDC | UNITE : m",
        "zone": [
          0.02,
          0.02,
          0.75,
          0.09
        ]
      },
      {
        "kind": "scale",
        "text": "Echelle 1:50",
        "zone": [
          0.84,
          0.05,
          0.99,
          0.09
        ]
      },
      {
        "kind": "dimension",
        "text": "HSP : 2,50 m",
        "zone": [
          0.66,
          0.17,
          0.82,
          0.22
        ]
      },
      {
        "kind": "room",
        "text": "Séjour : 5.00 x 4.00 m",
        "zone": [
          0.21,
          0.48,
          0.38,
          0.57
        ]
      },
      {
        "kind": "room",
        "text": "Cuisine : 3.00 x 4.00 m",
        "zone": [
          0.47,
          0.48,
          0.63,
          0.57
        ]
      },
      {
        "kind": "room",
        "text": "Chambre 1 : 4.00 x 3.00 m",
        "zone": [
          0.14,
          0.68,
          0.32,
          0.77
        ]
      },
      {
        "kind": "room",
        "text": "Sdb : 2.00 x 3.00 m",
        "zone": [
          0.41,
          0.68,
          0.57,
          0.77
        ]
      },
      {
        "kind": "dimension",
        "text": "Ouvertures Séjour: 1 porte 0,90 x 2,04 m; 2 fenêtres 1,20 x 1,15 m. Ouvertures Cuisine: 1 fenêtre 1,00 x 1,15 m",
        "zone": [
          0.66,
          0.27,
          1,
          0.4
        ]
      }
    ],
    "questions": [
      "Le plan graphique coté peut-il être fourni pour confirmer l’implantation des murs, des cloisons et des ouvertures ?",
      "Les cotes des pièces sont-elles prises entre faces finies ? La HSP de 2,50 m s’applique-t-elle à tout le RDC ?",
      "Quelles sont les épaisseurs et la composition des murs et cloisons ?",
      "Le tableau complet des menuiseries peut-il confirmer les ouvertures non renseignées et préciser si les dimensions indiquées sont des cotes de tableau ou de menuiserie ?"
    ]
  }
};
