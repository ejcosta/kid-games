# Jogos lá de casa

Jogos web simples para os miúdos. HTML + JavaScript puro, sem passo de build,
sem publicidade e sem pedidos à internet (funciona offline depois de abrir).

## Jogos

| Jogo | Para | Pasta |
|------|------|-------|
| 🚓🚒 Cidade dos Heróis | João (7 anos) | [`games/cidade`](games/cidade/) |

### Cidade dos Heróis
Uma cidade feita de peças de Lego com quatro modos:

- **🚓 Polícia** — conduzir o carro da polícia e apanhar o ladrão.
- **🚒 Bombeiros** — levar o camião até ao prédio a arder; a água sai sozinha quando está perto.
- **🏗️ Construir** — tocar num terreno 🚧, escolher casa/prédio/hospital/escola e montar peça a peça.
  Os edifícios ficam guardados na cidade (no próprio browser).
- **🚀 Espaço** — pilotar o foguetão à volta da Terra e apanhar 10 estrelas.

Controlo: tocar no ecrã (o carro vai até lá), as setas do ecrã, ou as setas/WASD do teclado.
Cada missão dá uma ⭐. As instruções também são ditas em voz alta (voz pt-PT do aparelho), para ele não precisar de ler.

## Correr localmente

Abrir `index.html` no browser, ou:

```sh
python3 -m http.server 8000
# abrir http://localhost:8000
```

## Publicar no GitHub Pages

Settings → Pages → *Deploy from a branch* → `main` / `(root)`.

## Adicionar um jogo novo

1. Criar `games/<nome>/index.html` (e os ficheiros que precisar).
2. Acrescentar um cartão em `index.html` na raiz.
