from openpyxl import Workbook
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE, Cell

_check_string_openpyxl = Cell.check_string


def _texte_sans_controle(self, value):
    """Caractère de contrôle (venu d'un fichier reçu ou d'une saisie) : retiré au lieu de faire
    échouer l'écriture du classeur entier (IllegalCharacterError, puis erreur 500)."""
    if isinstance(value, str):
        value = ILLEGAL_CHARACTERS_RE.sub("", value)
    return _check_string_openpyxl(self, value)


# Tous les classeurs écrits par l'application passent par ce module (neutraliser) :
# la règle vaut partout.
Cell.check_string = _texte_sans_controle


# Débuts de texte qu'un tableur peut prendre pour une formule (injection de formule, CWE-1236).
AMORCES_FORMULE = ("=", "+", "-", "@", "\t", "\r")


def cellule(c: Cell) -> None:
    """Une donnée n'est jamais une formule : un texte qui commence par = + - @, une tabulation ou un
    retour chariot reste du texte affiché tel quel, même si on ressaisit la cellule dans Excel."""
    if c.data_type == "f" or (isinstance(c.value, str) and c.value.startswith(AMORCES_FORMULE)):
        c.data_type = "s"
        c.quotePrefix = True


def neutraliser(wb: Workbook) -> Workbook:
    """Aucune cellule écrite par l'application n'est une formule : un texte venu des données
    (nom, valeur d'un fichier, libellé) qui commence par « = » reste un texte dans Excel."""
    for ws in wb.worksheets:
        for ligne in ws.iter_rows():
            for c in ligne:
                cellule(c)
    return wb
