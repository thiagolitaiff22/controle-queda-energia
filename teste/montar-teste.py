#!/usr/bin/env python3
"""Gera campo-teste.html (app de campo em MODO TESTE) a partir do campo.html.
Uso: python3 teste/montar-teste.py [outro-campo.html]   (na raiz do repositório)
Ex.: git show app-dinheiro-pago:campo.html > /tmp/c.html && python3 teste/montar-teste.py /tmp/c.html"""
import pathlib, re, sys
raiz = pathlib.Path(__file__).resolve().parent.parent
s = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else raiz / 'campo.html').read_text(encoding='utf-8')
js = (raiz / 'teste' / 'modo-teste.js').read_text(encoding='utf-8')
s = s.replace('<head>', '<head>\n<script>\n' + js + '\n</script>', 1)
s = s.replace('<title>Luz de Volta</title>', '<title>Luz de Volta · TESTE</title>', 1)
s = re.sub(r'<link rel="manifest"[^>]*>\n?', '', s, count=1)
(raiz / 'campo-teste.html').write_text(s, encoding='utf-8')
print('campo-teste.html gerado')
