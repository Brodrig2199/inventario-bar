"""
Une todos los archivos de apps-script/*.gs en un solo archivo para pegar en Código.gs del editor de Apps Script.

Uso (desde la carpeta del proyecto):
    python generar-codigo-gs.py

Resultado: para-pegar/Codigo.gs (esa carpeta no se sube a GitHub).
"""
from pathlib import Path

raiz = Path(__file__).resolve().parent
fuentes = sorted((raiz / 'apps-script').glob('*.gs'))
# Config primero (lo primero que alguien quiere ver/editar) y Main al final; el resto en orden alfabético.
orden = sorted(fuentes, key=lambda p: (p.stem != 'Config', p.stem == 'Main', p.stem.lower()))

partes = [
    '/**',
    ' * INVENTARIO BAR — BACKEND COMPLETO (archivo generado: pegar entero en Código.gs)',
    ' * No editar aquí: el código fuente está en apps-script/*.gs. Regenerar con: python generar-codigo-gs.py',
    ' */',
]
for f in orden:
    partes += ['', f'/* ======================= {f.name} ======================= */', '', f.read_text(encoding='utf8').rstrip()]

salida = raiz / 'para-pegar' / 'Codigo.gs'
salida.parent.mkdir(exist_ok=True)
salida.write_text('\n'.join(partes) + '\n', encoding='utf8')
print(f'{salida} ({len(orden)} archivos: {", ".join(f.stem for f in orden)})')
