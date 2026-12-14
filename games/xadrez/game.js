// Xadrez entre dois aparelhos.
// Regras: chess.js (lib/chess.js). Ligação: PeerJS (lib/peerjs.min.js), WebRTC de aparelho para aparelho.
// O servidor público gratuito do PeerJS (0.peerjs.com) só serve para os dois aparelhos se encontrarem
// pelo código; as jogadas seguem diretamente entre os aparelhos.
//
// Quem cria o jogo é o "anfitrião" e guarda o estado oficial (lista de jogadas). O convidado
// envia as suas jogadas; o anfitrião confirma e reenvia o estado sempre que há dúvidas
// (ligação nova, voltar atrás, jogo novo).
(function () {
  'use strict';

  var PREFIXO = 'jogoslacasa-xadrez-';       // id no servidor PeerJS = prefixo + código de 4 números
  var PEER_OPCOES = window.XADREZ_PEER || {}; // permite apontar para outro servidor PeerJS (testes)
  var GLIFO = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
  var VS = '︎'; // pede a versão "texto" do símbolo (evita emoji no iPad)
  var NOMES_PECA = { q: 'Rainha', r: 'Torre', b: 'Bispo', n: 'Cavalo' };
  var VALOR = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

  var $ = function (id) { return document.getElementById(id); };
  var chess = new Chess();

  // Estado da sessão
  var modo = null;        // 'anfitriao' | 'convidado' | 'local'
  var minhaCor = 'w';     // em modo local é a cor que está em baixo
  var nomes = { w: 'Brancas', b: 'Pretas' };
  var codigo = null;
  var peer = null, conn = null;
  var ligado = false;
  var selecionada = null, destinos = [];
  var rodado = false;     // o jogador pode rodar o tabuleiro à mão
  var aSair = false;
  var tentarLigarTimer = null;
  var pedidoVoltar = false;

  // ---------- Utilitários ----------
  function mostrar(id) {
    ['menu', 'ecraCor', 'ecraEspera', 'ecraEntrar', 'jogo'].forEach(function (e) { $(e).classList.toggle('hidden', e !== id); });
    if (id === 'jogo') arrumar();
  }
  function meuNome() { return ($('nome').value || '').trim() || 'Jogador'; }
  function corPT(c) { return c === 'w' ? 'brancas' : 'pretas'; }
  function outra(c) { return c === 'w' ? 'b' : 'w'; }
  function guardar(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function ler(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
  function apagar(k) { try { localStorage.removeItem(k); } catch (e) {} }

  var audio = null;
  function som(freq, dur, tipo, vol) {
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      var o = audio.createOscillator(), g = audio.createGain();
      o.type = tipo || 'sine'; o.frequency.value = freq;
      g.gain.setValueAtTime(vol || .15, audio.currentTime);
      g.gain.exponentialRampToValueAtTime(.001, audio.currentTime + dur);
      o.connect(g); g.connect(audio.destination); o.start(); o.stop(audio.currentTime + dur);
    } catch (e) {}
  }
  function somJogada(captura) { som(captura ? 330 : 520, .12, 'triangle', .2); }
  function somXeque() { som(880, .15, 'square', .08); setTimeout(function () { som(660, .2, 'square', .08); }, 160); }
  function somFim() { [523, 659, 784, 1047].forEach(function (f, i) { setTimeout(function () { som(f, .3, 'triangle', .2); }, i * 150); }); }

  // ---------- Jogadas ----------
  function listaJogadas() {
    return chess.history({ verbose: true }).map(function (m) { return { from: m.from, to: m.to, promotion: m.promotion }; });
  }
  function carregarJogadas(lista) {
    chess.reset();
    for (var i = 0; i < lista.length; i++) if (!chess.move(lista[i])) break;
  }
  function guardarJogo() {
    if (modo === 'anfitriao') guardar('xadrez-anfitriao', { codigo: codigo, cor: minhaCor, nomes: nomes, jogadas: listaJogadas(), quando: Date.now() });
    if (modo === 'local') guardar('xadrez-local', { nomes: nomes, jogadas: listaJogadas(), quando: Date.now() });
  }

  // Pode o jogador deste aparelho mexer agora?
  function possoMexer() {
    if (chess.game_over()) return false;
    if (modo === 'local') return true;
    return ligado && chess.turn() === minhaCor;
  }

  function aplicarJogada(m, deMim) {
    var antes = chess.get(m.to);
    var feita = chess.move(m);
    if (!feita) return null;
    selecionada = null; destinos = [];
    desenhar(feita.to);
    somJogada(!!feita.captured || !!antes);
    if (chess.in_check() && !chess.in_checkmate()) { avisoXeque(); somXeque(); }
    guardarJogo();
    if (deMim) enviar({ t: 'jogada', from: feita.from, to: feita.to, promotion: feita.promotion, n: chess.history().length - 1 });
    if (chess.game_over()) setTimeout(fimDeJogo, 500);
    return feita;
  }

  function tocarCasa(sq) {
    if (!possoMexer()) {
      if (modo !== 'local' && !chess.game_over() && ligado) piscarEstado();
      return;
    }
    var p = chess.get(sq);
    if (selecionada && destinos.indexOf(sq) >= 0) {
      var promo = chess.moves({ square: selecionada, verbose: true }).some(function (m) { return m.to === sq && m.promotion; });
      var de = selecionada;
      if (promo) escolherPromocao(chess.turn(), function (peca) { aplicarJogada({ from: de, to: sq, promotion: peca }, true); });
      else aplicarJogada({ from: de, to: sq }, true);
      return;
    }
    if (p && p.color === chess.turn() && selecionada !== sq) {
      selecionada = sq;
      destinos = chess.moves({ square: sq, verbose: true }).map(function (m) { return m.to; });
      if (!destinos.length) som(200, .1, 'sine', .1);
    } else {
      selecionada = null; destinos = [];
    }
    desenhar();
  }

  // ---------- Tabuleiro ----------
  function emBaixo() {
    var c = modo === 'local' ? 'w' : minhaCor;
    return rodado ? outra(c) : c;
  }

  function desenhar(acabouDeChegar) {
    var tab = $('tabuleiro');
    tab.innerHTML = '';
    var baixo = emBaixo();
    var hist = chess.history({ verbose: true });
    var ultima = hist[hist.length - 1];
    var reiXeque = null;
    if (chess.in_check()) {
      var b = chess.board();
      for (var r = 0; r < 8; r++) for (var f = 0; f < 8; f++) {
        var x = b[r][f];
        if (x && x.type === 'k' && x.color === chess.turn()) reiXeque = 'abcdefgh'[f] + (8 - r);
      }
    }
    var tam = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tam')) || 400;
    var fonte = Math.floor(tam / 8 * 0.78);
    for (var lin = 0; lin < 8; lin++) {
      for (var col = 0; col < 8; col++) {
        var file = baixo === 'w' ? col : 7 - col;
        var rank = baixo === 'w' ? 7 - lin : lin;
        var sq = 'abcdefgh'[file] + (rank + 1);
        var d = document.createElement('div');
        d.className = 'sq ' + ((file + rank) % 2 ? 'claro' : 'escuro');
        d.dataset.sq = sq;
        if (ultima && (ultima.from === sq || ultima.to === sq)) d.classList.add('ultima');
        if (selecionada === sq) d.classList.add('sel');
        if (reiXeque === sq) d.classList.add('xeque');
        var p = chess.get(sq);
        if (destinos.indexOf(sq) >= 0) {
          var mk = document.createElement('div');
          mk.className = p ? 'anel' : 'ponto';
          d.appendChild(mk);
        }
        if (col === 0) { var n = document.createElement('span'); n.className = 'coord n'; n.textContent = rank + 1; d.appendChild(n); }
        if (lin === 7) { var l = document.createElement('span'); l.className = 'coord l'; l.textContent = 'abcdefgh'[file]; d.appendChild(l); }
        if (p) {
          var s = document.createElement('span');
          s.className = 'peca ' + p.color + (acabouDeChegar === sq ? ' salta' : '');
          s.style.fontSize = fonte + 'px';
          s.textContent = GLIFO[p.type] + VS;
          d.appendChild(s);
          if (possoMexer() && p.color === chess.turn()) d.classList.add('minha');
        }
        tab.appendChild(d);
      }
    }
    atualizarPainel();
  }

  function capturadas(cor) {
    // peças da cor 'cor' que já foram comidas
    var inicio = { p: 8, n: 2, b: 2, r: 2, q: 1 };
    var b = chess.board();
    b.forEach(function (row) { row.forEach(function (x) { if (x && x.color === cor && inicio[x.type] !== undefined) inicio[x.type]--; }); });
    var out = '', pontos = 0;
    ['q', 'r', 'b', 'n', 'p'].forEach(function (t) {
      for (var i = 0; i < Math.max(0, inicio[t]); i++) { out += GLIFO[t] + VS; pontos += VALOR[t]; }
    });
    return { txt: out, pontos: pontos };
  }

  function atualizarPainel() {
    var baixo = emBaixo(), topo = outra(baixo);
    [['jogBaixo', baixo], ['jogTopo', topo]].forEach(function (par) {
      var el = $(par[0]), c = par[1];
      el.querySelector('.cor').innerHTML = '<span class="peca ' + c + '">♚' + VS + '</span>';
      el.querySelector('.nm').textContent = nomes[c];
      // à frente do nome, as peças do adversário que este jogador já comeu
      var cap = capturadas(outra(c));
      var capSpan = el.querySelector('.cap');
      capSpan.innerHTML = '';
      if (cap.txt) {
        var s = document.createElement('span');
        s.className = 'peca ' + outra(c);
        s.textContent = cap.txt;
        capSpan.appendChild(s);
      }
      el.classList.toggle('vez', !chess.game_over() && chess.turn() === c);
    });
    var est = $('estado');
    var vez = chess.turn();
    if (chess.in_checkmate()) est.textContent = '🏆 Xeque-mate! Ganhou ' + nomes[outra(vez)] + '!';
    else if (chess.game_over()) est.textContent = '🤝 Empate!';
    else if (modo === 'local') est.textContent = (chess.in_check() ? '⚠️ Xeque! ' : '') + 'Vez de ' + nomes[vez] + ' (' + corPT(vez) + ')';
    else if (vez === minhaCor) est.textContent = (chess.in_check() ? '⚠️ Xeque! Salva o rei!' : '👉 É a tua vez!');
    else est.textContent = '⏳ Vez de ' + nomes[vez] + '…';

    var lg = $('ligacao');
    if (modo === 'local') { lg.textContent = ''; lg.className = ''; }
    else if (ligado) { lg.textContent = '🟢 Ligado · código ' + codigo; lg.className = ''; }
    else if (modo === 'anfitriao') { lg.textContent = '🔴 À espera que ' + nomes[outra(minhaCor)] + ' volte a entrar com o código ' + codigo; lg.className = 'mal'; }
    else { lg.textContent = '🔴 Sem ligação · a tentar ligar outra vez… (código ' + codigo + ')'; lg.className = 'mal'; }
    $('btVoltarAtras').disabled = chess.history().length === 0 || (modo !== 'local' && !ligado);
  }

  function piscarEstado() {
    var e = $('estado');
    e.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.15)' }, { transform: 'scale(1)' }], { duration: 400 });
  }

  function avisoXeque() {
    var a = $('xequeAviso');
    a.classList.remove('hidden');
    var s = a.querySelector('span');
    s.style.animation = 'none'; void s.offsetWidth; s.style.animation = '';
    clearTimeout(avisoXeque.t);
    avisoXeque.t = setTimeout(function () { a.classList.add('hidden'); }, 1300);
  }

  // Tamanho do tabuleiro conforme o ecrã
  function arrumar() {
    var W = window.innerWidth, H = window.innerHeight;
    var root = document.documentElement;
    var tam;
    if (W >= H) {
      var lado = Math.min(W * 0.38, 360);
      tam = Math.min(H - 16, W - lado - 40);
    } else {
      root.style.setProperty('--tam', Math.min(W - 16, 300) + 'px');
      var outros = 0;
      ['estado', 'jogTopo', 'jogBaixo', 'ligacao'].forEach(function (id) { outros += $(id).offsetHeight; });
      outros += document.querySelector('.ferramentas').offsetHeight + 6 * 12;
      tam = Math.min(W - 16, H - outros);
    }
    tam = Math.max(240, Math.floor(tam / 8) * 8);
    root.style.setProperty('--tam', tam + 'px');
    var t = $('tabuleiro');
    t.style.width = t.style.height = tam + 'px';
    if (!$('jogo').classList.contains('hidden')) desenhar();
  }
  window.addEventListener('resize', arrumar);

  // ---------- Janelas ----------
  function abrirModal(html) { $('caixa').innerHTML = html; $('modal').classList.remove('hidden'); }
  function fecharModal() { $('modal').classList.add('hidden'); }

  function escolherPromocao(cor, cb) {
    var h = '<h2>O peão chegou ao fim!</h2><p>Em que peça se transforma?</p><div class="promo">';
    ['q', 'r', 'b', 'n'].forEach(function (t) {
      h += '<button data-p="' + t + '" title="' + NOMES_PECA[t] + '"><span class="peca ' + cor + '">' + GLIFO[t] + VS + '</span></button>';
    });
    abrirModal(h + '</div>');
    $('caixa').querySelectorAll('[data-p]').forEach(function (b) {
      b.onclick = function () { fecharModal(); cb(b.dataset.p); };
    });
  }

  function fimDeJogo() {
    if (!chess.game_over()) return;
    var h;
    if (chess.in_checkmate()) {
      var vencedor = outra(chess.turn());
      var eu = modo === 'local' || vencedor === minhaCor;
      h = '<div class="grande">' + (eu ? '🏆' : '👏') + '</div><h2>Xeque-mate!</h2><p>Ganhou <b>' + nomes[vencedor] + '</b>' +
        (modo !== 'local' && !eu ? '. Boa luta! Para a próxima ganhas tu!' : '! Muito bem!') + '</p>';
      somFim();
    } else {
      var motivo = chess.in_stalemate() ? 'O rei não se pode mexer mas não está em xeque (afogado).'
        : chess.insufficient_material() ? 'Já não há peças que cheguem para dar xeque-mate.'
        : chess.in_threefold_repetition() ? 'A mesma posição repetiu-se três vezes.'
        : 'Regra das 50 jogadas.';
      h = '<div class="grande">🤝</div><h2>Empate!</h2><p>' + motivo + '</p>';
    }
    h += '<div class="row"><button class="big verde" id="btNovo">🔁 Jogar outra vez</button>' +
      '<button class="big cinza" id="btVer">👀 Ver o tabuleiro</button></div>';
    abrirModal(h);
    $('btNovo').onclick = function () { fecharModal(); pedirJogoNovo(); };
    $('btVer').onclick = fecharModal;
  }

  function pedirJogoNovo() {
    if (modo === 'local') { chess.reset(); var w = nomes.w; nomes.w = nomes.b; nomes.b = w; guardarJogo(); desenhar(); return; }
    if (modo === 'anfitriao') jogoNovoAnfitriao();
    else enviar({ t: 'novo' });
  }

  // Jogo novo: trocam-se as cores, para cada um começar com as brancas à vez.
  function jogoNovoAnfitriao() {
    chess.reset();
    minhaCor = outra(minhaCor);
    var n = {}; n[minhaCor] = nomes[outra(minhaCor)]; n[outra(minhaCor)] = nomes[minhaCor];
    nomes = n;
    rodado = false;
    guardarJogo();
    enviarEstado();
    fecharModal();
    desenhar();
  }

  // Voltar atrás: desfaz a(s) última(s) jogada(s) de quem pediu, até ser outra vez a vez dele.
  function desfazerPara(cor) {
    var hist = chess.history({ verbose: true });
    if (!hist.length) return;
    // tira jogadas até a última desfeita ser de 'cor'
    var n = 0;
    for (var i = hist.length - 1; i >= 0; i--) { n++; if (hist[i].color === cor) break; }
    if (hist[hist.length - n].color !== cor) return; // essa cor ainda não jogou
    for (var k = 0; k < n; k++) chess.undo();
    selecionada = null; destinos = [];
  }

  function pedirVoltarAtras() {
    if (!chess.history().length) return;
    if (modo === 'local') { chess.undo(); selecionada = null; destinos = []; guardarJogo(); desenhar(); return; }
    var hist = chess.history({ verbose: true });
    if (!hist.some(function (m) { return m.color === minhaCor; })) return;
    pedidoVoltar = true;
    enviar({ t: 'pedeVoltar' });
    abrirModal('<div class="grande">⏳</div><h2>Voltar atrás</h2><p>Perguntei a <b>' + nomes[outra(minhaCor)] + '</b> se deixa…</p>' +
      '<button class="big cinza" id="btCancelaPedido">Deixa estar</button>');
    $('btCancelaPedido').onclick = function () { pedidoVoltar = false; fecharModal(); };
  }

  function recebiPedidoVoltar() {
    var quem = nomes[outra(minhaCor)];
    abrirModal('<div class="grande">↶</div><h2>' + quem + ' quer voltar atrás</h2><p>Deixas desfazer a última jogada?</p>' +
      '<div class="row"><button class="big verde" id="btSim">👍 Sim</button><button class="big vermelho" id="btNao">✋ Não</button></div>');
    $('btSim').onclick = function () {
      fecharModal();
      if (modo === 'anfitriao') { desfazerPara(outra(minhaCor)); guardarJogo(); enviarEstado(); desenhar(); }
      else enviar({ t: 'voltarSim' });
    };
    $('btNao').onclick = function () { fecharModal(); enviar({ t: 'voltarNao' }); };
  }

  // ---------- Rede ----------
  function enviar(msg) { if (conn && conn.open) conn.send(msg); }
  function enviarEstado() {
    enviar({ t: 'estado', jogadas: listaJogadas(), corConvidado: outra(minhaCor), nomes: nomes });
  }

  function novoPeer(id, cbAberto, cbErro) {
    var p = new Peer(id, Object.assign({ debug: 1 }, PEER_OPCOES));
    p.on('open', cbAberto);
    p.on('error', cbErro);
    p.on('disconnected', function () { if (!aSair && !p.destroyed) setTimeout(function () { if (!p.destroyed) p.reconnect(); }, 1500); });
    return p;
  }

  // --- Anfitrião ---
  function criarJogo(cor, retomar) {
    modo = 'anfitriao';
    aSair = false;
    minhaCor = cor;
    if (!retomar) { chess.reset(); codigo = String(1000 + Math.floor(Math.random() * 9000)); }
    nomes = {}; nomes[minhaCor] = meuNome(); nomes[outra(minhaCor)] = retomar ? retomar.nomes[outra(minhaCor)] : '…';
    mostrar('ecraEspera');
    $('codigo').textContent = codigo;
    var url = location.origin + location.pathname + '?sala=' + codigo;
    $('linkJogo').textContent = url;
    desenharQR(url);
    $('txtEspera').textContent = 'A preparar';
    $('erroEspera').classList.add('hidden');
    var tentativas = 0;
    (function abrir() {
      peer = novoPeer(PREFIXO + codigo, function () {
        $('txtEspera').textContent = 'À espera do outro jogador';
        guardarJogo();
      }, function (err) {
        if (err.type === 'unavailable-id') {
          peer.destroy();
          if (retomar && tentativas++ < 15) { $('txtEspera').textContent = 'A recuperar o jogo'; setTimeout(abrir, 2000); return; }
          if (retomar) { retomar = null; chess.reset(); }
          codigo = String(1000 + Math.floor(Math.random() * 9000));
          $('codigo').textContent = codigo;
          url = location.origin + location.pathname + '?sala=' + codigo;
          $('linkJogo').textContent = url; desenharQR(url);
          abrir();
        } else if (err.type === 'network' || err.type === 'server-error' || err.type === 'socket-error' || err.type === 'socket-closed') {
          mostrarErroRede('erroEspera');
          if (!peer.open && !aSair) { peer.destroy(); setTimeout(abrir, 4000); }
        } else if (err.type === 'browser-incompatible') {
          mostrarErro('erroEspera', 'Este browser não consegue jogar em rede. Experimenta o Chrome ou o Safari atualizados.');
        } else {
          console.warn('peer erro', err.type, err);
        }
      });
      peer.on('connection', function (c) {
        if (conn && conn.open && conn !== c) { conn.close(); } // fica só a ligação mais recente
        conn = c;
        c.on('open', function () { ligado = true; });
        c.on('data', function (m) { recebidoAnfitriao(c, m); });
        c.on('close', function () { if (conn === c) { ligado = false; if (modo) atualizarPainel(); } });
        c.on('error', function () {});
      });
    })();
  }

  function recebidoAnfitriao(c, m) {
    if (!m || c !== conn) return;
    switch (m.t) {
      case 'ola':
        ligado = true;
        nomes[outra(minhaCor)] = String(m.nome || 'Convidado').slice(0, 14);
        guardarJogo();
        enviarEstado();
        fecharModal();
        mostrar('jogo');
        som(660, .15, 'triangle', .2);
        break;
      case 'jogada':
        if (chess.turn() !== outra(minhaCor) || m.n !== chess.history().length || !aplicarJogada(m, false)) enviarEstado();
        break;
      case 'pedeEstado': enviarEstado(); break;
      case 'novo': jogoNovoAnfitriao(); break;
      case 'pedeVoltar': recebiPedidoVoltar(); break;
      case 'voltarSim':
        if (pedidoVoltar) { pedidoVoltar = false; desfazerPara(minhaCor); guardarJogo(); enviarEstado(); fecharModal(); desenhar(); }
        break;
      case 'voltarNao': respostaNao(); break;
    }
  }

  function respostaNao() {
    pedidoVoltar = false;
    abrirModal('<div class="grande">✋</div><h2>Não deixou</h2><p>' + nomes[outra(minhaCor)] + ' quer continuar o jogo assim.</p>' +
      '<button class="big verde" id="btOk">OK</button>');
    $('btOk').onclick = fecharModal;
  }

  // --- Convidado ---
  function entrarJogo(cod) {
    modo = 'convidado';
    aSair = false;
    codigo = cod;
    guardar('xadrez-convidado', { codigo: cod, quando: Date.now() });
    $('txtLigar').classList.remove('hidden');
    $('erroEntrar').classList.add('hidden');
    if (peer && !peer.destroyed) peer.destroy();
    peer = novoPeer(undefined, function () { ligarAoAnfitriao(); }, function (err) {
      if (err.type === 'peer-unavailable') {
        if (ligado || $('jogo').classList.contains('hidden') === false) { agendarNovaLigacao(); return; }
        $('txtLigar').classList.add('hidden');
        mostrarErro('erroEntrar', 'Não encontrei o jogo ' + cod + '. O código está certo? O outro aparelho tem o jogo aberto?');
      } else if (err.type === 'network' || err.type === 'server-error' || err.type === 'socket-error' || err.type === 'socket-closed') {
        if (!$('jogo').classList.contains('hidden')) agendarNovaLigacao();
        else { $('txtLigar').classList.add('hidden'); mostrarErroRede('erroEntrar'); }
      } else if (err.type === 'browser-incompatible') {
        $('txtLigar').classList.add('hidden');
        mostrarErro('erroEntrar', 'Este browser não consegue jogar em rede. Experimenta o Chrome ou o Safari atualizados.');
      } else console.warn('peer erro', err.type, err);
    });
  }

  function ligarAoAnfitriao() {
    if (aSair || !peer || peer.destroyed) return;
    if (!peer.open) { agendarNovaLigacao(); return; }
    var c = peer.connect(PREFIXO + codigo, { reliable: true });
    conn = c;
    var abriu = false;
    var limite = setTimeout(function () { if (!abriu && conn === c) { c.close(); agendarNovaLigacao(); } }, 12000);
    c.on('open', function () {
      abriu = true; clearTimeout(limite);
      ligado = true;
      c.send({ t: 'ola', nome: meuNome() });
    });
    c.on('data', function (m) { if (conn === c) recebidoConvidado(m); });
    c.on('close', function () {
      if (conn !== c) return;
      ligado = false;
      if (!$('jogo').classList.contains('hidden')) { atualizarPainel(); agendarNovaLigacao(); }
    });
    c.on('error', function () {});
  }

  function agendarNovaLigacao() {
    if (aSair || modo !== 'convidado') return;
    clearTimeout(tentarLigarTimer);
    tentarLigarTimer = setTimeout(ligarAoAnfitriao, 3000);
  }

  function recebidoConvidado(m) {
    if (!m) return;
    switch (m.t) {
      case 'estado':
        var mudouCor = minhaCor !== m.corConvidado;
        minhaCor = m.corConvidado;
        nomes = m.nomes;
        if (mudouCor) rodado = false;
        carregarJogadas(m.jogadas || []);
        selecionada = null; destinos = [];
        ligado = true;
        if ($('jogo').classList.contains('hidden')) { mostrar('jogo'); som(660, .15, 'triangle', .2); }
        if (!chess.game_over()) fecharModal();
        desenhar();
        break;
      case 'jogada':
        if (chess.turn() !== outra(minhaCor) || m.n !== chess.history().length || !aplicarJogada(m, false)) enviar({ t: 'pedeEstado' });
        break;
      case 'pedeVoltar': recebiPedidoVoltar(); break;
      case 'voltarNao': respostaNao(); break;
    }
  }

  function mostrarErro(id, txt) { var e = $(id); e.textContent = txt; e.classList.remove('hidden'); }
  function mostrarErroRede(id) {
    mostrarErro(id, 'Não consegui ligar à internet. Confirma que o aparelho tem rede e tenta outra vez.');
  }

  function desenharQR(url) {
    try {
      var qr = qrcode(0, 'M');
      qr.addData(url); qr.make();
      $('qr').innerHTML = qr.createSvgTag({ cellSize: 6, margin: 0, scalable: true });
    } catch (e) { $('qr').innerHTML = ''; }
  }

  function sair() {
    aSair = true;
    clearTimeout(tentarLigarTimer);
    if (conn) try { conn.close(); } catch (e) {}
    if (peer) try { peer.destroy(); } catch (e) {}
    conn = null; peer = null; ligado = false; modo = null; rodado = false;
    selecionada = null; destinos = [];
    fecharModal();
    history.replaceState(null, '', location.pathname);
    atualizarMenu();
    mostrar('menu');
  }

  // ---------- Menu ----------
  function atualizarMenu() {
    var a = ler('xadrez-anfitriao'), l = ler('xadrez-local');
    var dia = 24 * 3600 * 1000;
    var cand = null;
    if (a && Date.now() - a.quando < dia && a.jogadas && a.jogadas.length) cand = { tipo: 'anfitriao', d: a };
    if (l && Date.now() - l.quando < dia && l.jogadas && l.jogadas.length && (!cand || l.quando > a.quando)) cand = { tipo: 'local', d: l };
    $('btContinuar').classList.toggle('hidden', !cand);
    atualizarMenu.cand = cand;
    if (cand) $('txtContinuar').textContent = cand.tipo === 'local' ? 'Continuar jogo neste aparelho' : 'Continuar jogo ' + cand.d.codigo;
  }

  function iniciarLocal(guardado) {
    modo = 'local'; aSair = false; rodado = false;
    chess.reset();
    if (guardado) { nomes = guardado.nomes; carregarJogadas(guardado.jogadas); }
    else nomes = { w: meuNome(), b: meuNome() === 'João' ? 'Pai' : 'João' };
    mostrar('jogo');
    desenhar();
  }

  function init() {
    var v = (window.GAME_VERSIONS || {}).xadrez;
    if (v) $('versao').textContent = 'v' + v.versao;
    $('nome').value = ler('xadrez-nome') || '';
    var marcarChips = function () {
      document.querySelectorAll('#nomesRapidos .chip').forEach(function (c) { c.classList.toggle('on', c.dataset.nome === $('nome').value.trim()); });
    };
    $('nome').addEventListener('input', function () { guardar('xadrez-nome', $('nome').value.trim()); marcarChips(); });
    document.querySelectorAll('#nomesRapidos .chip').forEach(function (c) {
      c.onclick = function () { $('nome').value = c.dataset.nome; guardar('xadrez-nome', c.dataset.nome); marcarChips(); };
    });
    marcarChips();

    $('btCriar').onclick = function () { mostrar('ecraCor'); };
    document.querySelectorAll('[data-cor]').forEach(function (b) {
      b.onclick = function () {
        var c = b.dataset.cor === '?' ? (Math.random() < .5 ? 'w' : 'b') : b.dataset.cor;
        criarJogo(c);
      };
    });
    $('btEntrar').onclick = function () { $('digitos').value = ''; $('erroEntrar').classList.add('hidden'); $('txtLigar').classList.add('hidden'); mostrar('ecraEntrar'); };
    $('btLocal').onclick = function () { iniciarLocal(null); };
    $('btContinuar').onclick = function () {
      var c = atualizarMenu.cand;
      if (!c) return;
      if (c.tipo === 'local') { iniciarLocal(c.d); return; }
      codigo = c.d.codigo;
      carregarJogadas(c.d.jogadas);
      criarJogo(c.d.cor, c.d);
    };
    document.querySelectorAll('[data-voltar]').forEach(function (b) { b.onclick = sair; });

    $('teclado').addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      var d = $('digitos');
      $('erroEntrar').classList.add('hidden');
      if (b.dataset.k === 'apagar') d.value = d.value.slice(0, -1);
      else if (b.dataset.k === 'ok') { if (d.value.length === 4) entrarJogo(d.value); }
      else if (d.value.length < 4) { d.value += b.textContent; if (d.value.length === 4) entrarJogo(d.value); }
    });
    document.addEventListener('keydown', function (e) {
      if ($('ecraEntrar').classList.contains('hidden')) return;
      var d = $('digitos');
      if (/^[0-9]$/.test(e.key) && d.value.length < 4) { d.value += e.key; if (d.value.length === 4) entrarJogo(d.value); }
      else if (e.key === 'Backspace') d.value = d.value.slice(0, -1);
    });

    $('tabuleiro').addEventListener('click', function (e) {
      var sq = e.target.closest('.sq'); if (sq) tocarCasa(sq.dataset.sq);
    });
    $('btRodar').onclick = function () { rodado = !rodado; desenhar(); };
    $('btVoltarAtras').onclick = pedirVoltarAtras;
    $('btSair').onclick = function () {
      abrirModal('<h2>Sair do jogo?</h2><p>' + (modo === 'local' ? 'Podes continuar mais tarde.' : 'O outro jogador fica sem adversário.') + '</p>' +
        '<div class="row"><button class="big vermelho" id="btSairSim">🚪 Sair</button><button class="big verde" id="btSairNao">♟ Continuar</button></div>');
      $('btSairSim').onclick = sair;
      $('btSairNao').onclick = fecharModal;
    };

    atualizarMenu();
    // Link ou QR com ?sala=1234 → entrar logo nesse jogo
    var sala = new URLSearchParams(location.search).get('sala');
    if (sala && /^\d{4}$/.test(sala)) {
      mostrar('ecraEntrar');
      $('digitos').value = sala;
      if (!$('nome').value.trim()) {
        // ainda não tem nome: pede-o primeiro (menu) e guarda o código
        mostrar('menu');
        $('btEntrar').onclick = function () { mostrar('ecraEntrar'); $('digitos').value = sala; entrarJogo(sala); };
        $('btEntrar').innerHTML = '<span class="ico">▶️</span>Entrar no jogo ' + sala;
      } else entrarJogo(sala);
    } else mostrar('menu');
  }

  init();
})();
