#!/usr/bin/env python3
"""Gera campo-teste.html (app de campo em MODO TESTE) a partir do campo.html.
Uso: python3 teste/montar-teste.py   (na raiz do repositório)"""
import pathlib, re
raiz = pathlib.Path(__file__).resolve().parent.parent
s = (raiz / 'campo.html').read_text(encoding='utf-8')
js = (raiz / 'teste' / 'modo-teste.js').read_text(encoding='utf-8')
s = s.replace('<head>', '<head>\n<script>\n' + js + '\n</script>', 1)
s = s.replace('<title>Luz de Volta</title>', '<title>Luz de Volta · TESTE</title>', 1)
s = re.sub(r'<link rel="manifest"[^>]*>\n?', '', s, count=1)
(raiz / 'campo-teste.html').write_text(s, encoding='utf-8')
print('campo-teste.html gerado')
