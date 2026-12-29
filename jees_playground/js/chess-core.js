/**
 * Strict Chess FEN parser, legal move generator (castling, en passant, promotions,
 * check/pin filtering), attack-map calculator, board diff & transition legality auditor,
 * and material-trajectory stability metrics (Tension / Coherence / Collapse).
 * Zero DOM dependencies — runs identically in browser and Node.js.
 */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.JEES_CHESS = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  const PIECE_CHARS = new Set(['P', 'N', 'B', 'R', 'Q', 'K', 'p', 'n', 'b', 'r', 'q', 'k']);

  const PIECE_GLYPHS = {
    P: '♙', N: '♘', B: '♗', R: '♖', Q: '♕', K: '♔',
    p: '♟', n: '♞', b: '♝', r: '♜', q: '♛', k: '♚'
  };

  const PIECE_NAMES = {
    P: 'White Pawn', N: 'White Knight', B: 'White Bishop', R: 'White Rook', Q: 'White Queen', K: 'White King',
    p: 'Black Pawn', n: 'Black Knight', b: 'Black Bishop', r: 'Black Rook', q: 'Black Queen', k: 'Black King'
  };

  const VALUES_JEES = { P: 1, N: 3, B: 3.25, R: 5, Q: 9, K: 0 };
  const VALUES_STANDARD = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 0 };

  const KNIGHT_OFFSETS = [
    [-2, -1], [-2, 1], [-1, -2], [-1, 2],
    [1, -2], [1, 2], [2, -1], [2, 1]
  ];
  const BISHOP_DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  const ROOK_DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const QUEEN_DIRS = BISHOP_DIRS.concat(ROOK_DIRS);
  const KING_OFFSETS = QUEEN_DIRS;

  function isWhitePiece(ch) {
    return ch !== null && ch >= 'A' && ch <= 'Z';
  }

  function pieceColor(ch) {
    if (!ch) return null;
    return isWhitePiece(ch) ? 'w' : 'b';
  }

  function inBounds(r, c) {
    return r >= 0 && r < 8 && c >= 0 && c < 8;
  }

  function sqToAlgebraic(r, c) {
    return FILES[c] + String(8 - r);
  }

  function algebraicToSq(alg) {
    if (typeof alg !== 'string' || alg.length !== 2) return null;
    const c = FILES.indexOf(alg[0].toLowerCase());
    const rankNum = Number(alg[1]);
    if (c < 0 || !Number.isInteger(rankNum) || rankNum < 1 || rankNum > 8) return null;
    return { r: 8 - rankNum, c };
  }

  function cloneBoard(board) {
    return board.map((row) => row.slice());
  }

  /**
   * Strictly parse a FEN string into structured state.
   * Throws descriptive Error on malformed FEN.
   */
  function parseFEN(fen) {
    if (typeof fen !== 'string') {
      throw new Error('FEN must be a string.');
    }
    const trimmed = fen.trim();
    if (!trimmed) {
      throw new Error('FEN string is empty.');
    }
    const parts = trimmed.split(/\s+/);
    if (parts.length < 1 || parts.length > 6) {
      throw new Error(`Expected 1 to 6 space-separated FEN fields, got ${parts.length}.`);
    }

    const placement = parts[0];
    const ranks = placement.split('/');
    if (ranks.length !== 8) {
      throw new Error(`Board placement must have 8 ranks separated by "/", got ${ranks.length}.`);
    }

    const board = [];
    let whiteKings = 0;
    let blackKings = 0;

    for (let r = 0; r < 8; r++) {
      const rankStr = ranks[r];
      const row = [];
      for (let i = 0; i < rankStr.length; i++) {
        const ch = rankStr[i];
        if (ch >= '1' && ch <= '8') {
          const count = Number(ch);
          for (let k = 0; k < count; k++) row.push(null);
        } else if (PIECE_CHARS.has(ch)) {
          if (ch === 'K') whiteKings++;
          if (ch === 'k') blackKings++;
          row.push(ch);
        } else {
          throw new Error(`Invalid piece/digit "${ch}" on rank ${8 - r}.`);
        }
      }
      if (row.length !== 8) {
        throw new Error(`Rank ${8 - r} expands to ${row.length} squares (expected 8).`);
      }
      board.push(row);
    }

    const turn = parts[1] || 'w';
    if (turn !== 'w' && turn !== 'b') {
      throw new Error(`Invalid side to move "${turn}" (expected "w" or "b").`);
    }

    const castling = parts[2] || '-';
    if (castling !== '-' && !/^(?!.*(.).*\1)[KQkq]{1,4}$/.test(castling)) {
      throw new Error(`Invalid castling rights "${castling}".`);
    }

    const ep = parts[3] || '-';
    if (ep !== '-') {
      const epSq = algebraicToSq(ep);
      if (!epSq || (epSq.r !== 2 && epSq.r !== 5)) {
        throw new Error(`Invalid en passant square "${ep}".`);
      }
    }

    const halfmove = parts[4] !== undefined ? Number(parts[4]) : 0;
    if (!Number.isInteger(halfmove) || halfmove < 0) {
      throw new Error(`Invalid halfmove clock "${parts[4]}".`);
    }

    const fullmove = parts[5] !== undefined ? Number(parts[5]) : 1;
    if (!Number.isInteger(fullmove) || fullmove < 1) {
      throw new Error(`Invalid fullmove number "${parts[5]}".`);
    }

    return {
      fen: `${placement} ${turn} ${castling} ${ep} ${halfmove} ${fullmove}`,
      placement,
      board,
      turn,
      castling,
      ep,
      halfmove,
      fullmove,
      whiteKings,
      blackKings
    };
  }

  /**
   * Safe wrapper returning { ok, state, error }.
   */
  function tryParseFEN(fen) {
    try {
      return { ok: true, state: parseFEN(fen), error: null };
    } catch (err) {
      return { ok: false, state: null, error: err.message };
    }
  }

  /**
   * Canonical key for transposition/interference matching (ignores halfmove/fullmove clocks).
   */
  function positionKey(state) {
    return `${state.placement} ${state.turn} ${state.castling} ${state.ep}`;
  }

  function serializeBoard(board) {
    const ranks = [];
    for (let r = 0; r < 8; r++) {
      let empty = 0;
      let s = '';
      for (let c = 0; c < 8; c++) {
        const p = board[r][c];
        if (!p) {
          empty++;
        } else {
          if (empty > 0) {
            s += String(empty);
            empty = 0;
          }
          s += p;
        }
      }
      if (empty > 0) s += String(empty);
      ranks.push(s);
    }
    return ranks.join('/');
  }

  function buildFEN(state) {
    const placement = serializeBoard(state.board);
    return `${placement} ${state.turn} ${state.castling || '-'} ${state.ep || '-'} ${state.halfmove} ${state.fullmove}`;
  }

  function findKing(board, color) {
    const target = color === 'w' ? 'K' : 'k';
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        if (board[r][c] === target) return { r, c };
      }
    }
    return null;
  }

  /**
   * Compute full attack counts for White and Black on every square.
   * Returns { white: 8x8, black: 8x8, net: 8x8 (white - black) }.
   */
  function computeAttackMaps(board) {
    const white = Array.from({ length: 8 }, () => new Array(8).fill(0));
    const black = Array.from({ length: 8 }, () => new Array(8).fill(0));

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = board[r][c];
        if (!p) continue;
        const col = pieceColor(p);
        const grid = col === 'w' ? white : black;
        const upper = p.toUpperCase();

        if (upper === 'P') {
          const dr = col === 'w' ? -1 : 1;
          if (inBounds(r + dr, c - 1)) grid[r + dr][c - 1]++;
          if (inBounds(r + dr, c + 1)) grid[r + dr][c + 1]++;
        } else if (upper === 'N') {
          for (const [dr, dc] of KNIGHT_OFFSETS) {
            if (inBounds(r + dr, c + dc)) grid[r + dr][c + dc]++;
          }
        } else if (upper === 'K') {
          for (const [dr, dc] of KING_OFFSETS) {
            if (inBounds(r + dr, c + dc)) grid[r + dr][c + dc]++;
          }
        } else {
          const dirs = upper === 'B' ? BISHOP_DIRS : (upper === 'R' ? ROOK_DIRS : QUEEN_DIRS);
          for (const [dr, dc] of dirs) {
            let nr = r + dr;
            let nc = c + dc;
            while (inBounds(nr, nc)) {
              grid[nr][nc]++;
              if (board[nr][nc] !== null) break;
              nr += dr;
              nc += dc;
            }
          }
        }
      }
    }

    const net = Array.from({ length: 8 }, (_, r) =>
      Array.from({ length: 8 }, (_, c) => white[r][c] - black[r][c])
    );
    return { white, black, net };
  }

  /**
   * True if square (r, c) is attacked by side `attackerColor`.
   */
  function isSquareAttacked(board, r, c, attackerColor) {
    const pawnChar = attackerColor === 'w' ? 'P' : 'p';
    const knightChar = attackerColor === 'w' ? 'N' : 'n';
    const bishopChar = attackerColor === 'w' ? 'B' : 'b';
    const rookChar = attackerColor === 'w' ? 'R' : 'r';
    const queenChar = attackerColor === 'w' ? 'Q' : 'q';
    const kingChar = attackerColor === 'w' ? 'K' : 'k';

    // Pawns attacking (r, c) sit opposite their movement direction
    const pawnRow = attackerColor === 'w' ? r + 1 : r - 1;
    if (inBounds(pawnRow, c - 1) && board[pawnRow][c - 1] === pawnChar) return true;
    if (inBounds(pawnRow, c + 1) && board[pawnRow][c + 1] === pawnChar) return true;

    for (const [dr, dc] of KNIGHT_OFFSETS) {
      if (inBounds(r + dr, c + dc) && board[r + dr][c + dc] === knightChar) return true;
    }

    for (const [dr, dc] of KING_OFFSETS) {
      if (inBounds(r + dr, c + dc) && board[r + dr][c + dc] === kingChar) return true;
    }

    for (const [dr, dc] of BISHOP_DIRS) {
      let nr = r + dr;
      let nc = c + dc;
      while (inBounds(nr, nc)) {
        const p = board[nr][nc];
        if (p) {
          if (p === bishopChar || p === queenChar) return true;
          break;
        }
        nr += dr;
        nc += dc;
      }
    }

    for (const [dr, dc] of ROOK_DIRS) {
      let nr = r + dr;
      let nc = c + dc;
      while (inBounds(nr, nc)) {
        const p = board[nr][nc];
        if (p) {
          if (p === rookChar || p === queenChar) return true;
          break;
        }
        nr += dr;
        nc += dc;
      }
    }

    return false;
  }

  function isInCheck(board, color) {
    const k = findKing(board, color);
    if (!k) return false;
    return isSquareAttacked(board, k.r, k.c, color === 'w' ? 'b' : 'w');
  }

  function stripCastlingFlag(castling, flag) {
    if (!castling || castling === '-') return '-';
    const next = castling.replace(flag, '');
    return next || '-';
  }

  /**
   * Apply a validated move object to a state and return the next FEN state.
   */
  function applyMove(state, move) {
    const board = cloneBoard(state.board);
    const moving = board[move.fromR][move.fromC];
    const target = board[move.toR][move.toC];
    const color = state.turn;
    const nextTurn = color === 'w' ? 'b' : 'w';

    board[move.fromR][move.fromC] = null;

    if (move.isEnPassant) {
      const capRow = color === 'w' ? move.toR + 1 : move.toR - 1;
      board[capRow][move.toC] = null;
    }

    if (move.promotion) {
      board[move.toR][move.toC] = color === 'w' ? move.promotion.toUpperCase() : move.promotion.toLowerCase();
    } else {
      board[move.toR][move.toC] = moving;
    }

    if (move.isCastleKingSide) {
      const row = color === 'w' ? 7 : 0;
      board[row][5] = board[row][7];
      board[row][7] = null;
    } else if (move.isCastleQueenSide) {
      const row = color === 'w' ? 7 : 0;
      board[row][3] = board[row][0];
      board[row][0] = null;
    }

    // Update castling rights
    let castling = state.castling;
    if (moving === 'K') {
      castling = stripCastlingFlag(castling, 'K');
      castling = stripCastlingFlag(castling, 'Q');
    } else if (moving === 'k') {
      castling = stripCastlingFlag(castling, 'k');
      castling = stripCastlingFlag(castling, 'q');
    }
    if ((move.fromR === 7 && move.fromC === 7) || (move.toR === 7 && move.toC === 7)) {
      castling = stripCastlingFlag(castling, 'K');
    }
    if ((move.fromR === 7 && move.fromC === 0) || (move.toR === 7 && move.toC === 0)) {
      castling = stripCastlingFlag(castling, 'Q');
    }
    if ((move.fromR === 0 && move.fromC === 7) || (move.toR === 0 && move.toC === 7)) {
      castling = stripCastlingFlag(castling, 'k');
    }
    if ((move.fromR === 0 && move.fromC === 0) || (move.toR === 0 && move.toC === 0)) {
      castling = stripCastlingFlag(castling, 'q');
    }

    // Update en passant square
    let ep = '-';
    if (moving && moving.toUpperCase() === 'P' && Math.abs(move.toR - move.fromR) === 2) {
      const epR = (move.fromR + move.toR) / 2;
      ep = sqToAlgebraic(epR, move.fromC);
    }

    const isPawnMove = moving && moving.toUpperCase() === 'P';
    const isCapture = target !== null || move.isEnPassant;
    const halfmove = (isPawnMove || isCapture) ? 0 : state.halfmove + 1;
    const fullmove = color === 'b' ? state.fullmove + 1 : state.fullmove;

    const nextState = {
      board,
      turn: nextTurn,
      castling,
      ep,
      halfmove,
      fullmove
    };
    const fen = buildFEN(nextState);
    return parseFEN(fen);
  }

  /**
   * Generate all legal moves from a parsed FEN state.
   * Each move includes uci, from/to algebraic & indices, piece, capture, promotion, flags, and resulting state.
   */
  function generateLegalMoves(stateOrFen) {
    const state = typeof stateOrFen === 'string' ? parseFEN(stateOrFen) : stateOrFen;
    if (state.whiteKings !== 1 || state.blackKings !== 1) {
      return [];
    }

    const { board, turn, castling, ep } = state;
    const opp = turn === 'w' ? 'b' : 'w';
    const epSq = ep !== '-' ? algebraicToSq(ep) : null;
    const pseudo = [];

    function pushMove(fromR, fromC, toR, toC, extras) {
      const p = board[fromR][fromC];
      const promo = extras && extras.promotion ? extras.promotion : null;
      const uci = sqToAlgebraic(fromR, fromC) + sqToAlgebraic(toR, toC) + (promo ? promo.toLowerCase() : '');
      pseudo.push({
        fromR, fromC, toR, toC,
        from: sqToAlgebraic(fromR, fromC),
        to: sqToAlgebraic(toR, toC),
        uci,
        piece: p,
        captured: (extras && extras.isEnPassant) ? (turn === 'w' ? 'p' : 'P') : board[toR][toC],
        promotion: promo,
        isEnPassant: Boolean(extras && extras.isEnPassant),
        isCastleKingSide: Boolean(extras && extras.isCastleKingSide),
        isCastleQueenSide: Boolean(extras && extras.isCastleQueenSide)
      });
    }

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = board[r][c];
        if (!p || pieceColor(p) !== turn) continue;
        const upper = p.toUpperCase();

        if (upper === 'P') {
          const dr = turn === 'w' ? -1 : 1;
          const startRank = turn === 'w' ? 6 : 1;
          const promoRank = turn === 'w' ? 0 : 7;

          // Single push
          const nr = r + dr;
          if (inBounds(nr, c) && board[nr][c] === null) {
            if (nr === promoRank) {
              for (const pr of ['q', 'r', 'b', 'n']) pushMove(r, c, nr, c, { promotion: pr });
            } else {
              pushMove(r, c, nr, c);
              // Double push
              const nr2 = r + 2 * dr;
              if (r === startRank && board[nr2][c] === null) {
                pushMove(r, c, nr2, c);
              }
            }
          }

          // Captures + En Passant
          for (const dc of [-1, 1]) {
            const nc = c + dc;
            if (!inBounds(nr, nc)) continue;
            const tgt = board[nr][nc];
            if (tgt && pieceColor(tgt) === opp) {
              if (nr === promoRank) {
                for (const pr of ['q', 'r', 'b', 'n']) pushMove(r, c, nr, nc, { promotion: pr });
              } else {
                pushMove(r, c, nr, nc);
              }
            } else if (epSq && epSq.r === nr && epSq.c === nc) {
              pushMove(r, c, nr, nc, { isEnPassant: true });
            }
          }
        } else if (upper === 'N') {
          for (const [dr, dc] of KNIGHT_OFFSETS) {
            const nr = r + dr;
            const nc = c + dc;
            if (!inBounds(nr, nc)) continue;
            if (!board[nr][nc] || pieceColor(board[nr][nc]) === opp) {
              pushMove(r, c, nr, nc);
            }
          }
        } else if (upper === 'K') {
          for (const [dr, dc] of KING_OFFSETS) {
            const nr = r + dr;
            const nc = c + dc;
            if (!inBounds(nr, nc)) continue;
            if (!board[nr][nc] || pieceColor(board[nr][nc]) === opp) {
              pushMove(r, c, nr, nc);
            }
          }

          // Castling
          const homeRow = turn === 'w' ? 7 : 0;
          if (r === homeRow && c === 4 && !isSquareAttacked(board, homeRow, 4, opp)) {
            const kFlag = turn === 'w' ? 'K' : 'k';
            const qFlag = turn === 'w' ? 'Q' : 'q';
            const rookChar = turn === 'w' ? 'R' : 'r';

            if (castling.includes(kFlag) &&
                board[homeRow][7] === rookChar &&
                board[homeRow][5] === null &&
                board[homeRow][6] === null &&
                !isSquareAttacked(board, homeRow, 5, opp) &&
                !isSquareAttacked(board, homeRow, 6, opp)) {
              pushMove(homeRow, 4, homeRow, 6, { isCastleKingSide: true });
            }

            if (castling.includes(qFlag) &&
                board[homeRow][0] === rookChar &&
                board[homeRow][1] === null &&
                board[homeRow][2] === null &&
                board[homeRow][3] === null &&
                !isSquareAttacked(board, homeRow, 3, opp) &&
                !isSquareAttacked(board, homeRow, 2, opp)) {
              pushMove(homeRow, 4, homeRow, 2, { isCastleQueenSide: true });
            }
          }
        } else {
          const dirs = upper === 'B' ? BISHOP_DIRS : (upper === 'R' ? ROOK_DIRS : QUEEN_DIRS);
          for (const [dr, dc] of dirs) {
            let nr = r + dr;
            let nc = c + dc;
            while (inBounds(nr, nc)) {
              const tgt = board[nr][nc];
              if (!tgt) {
                pushMove(r, c, nr, nc);
              } else {
                if (pieceColor(tgt) === opp) pushMove(r, c, nr, nc);
                break;
              }
              nr += dr;
              nc += dc;
            }
          }
        }
      }
    }

    // Filter out moves leaving own king in check
    const legal = [];
    for (const m of pseudo) {
      const nextState = applyMove(state, m);
      if (!isInCheck(nextState.board, turn)) {
        legal.push({
          ...m,
          label: formatMoveShort(m),
          givesCheck: isInCheck(nextState.board, opp),
          nextState
        });
      }
    }
    return legal;
  }

  function formatMoveShort(m) {
    if (m.isCastleKingSide) return 'O-O';
    if (m.isCastleQueenSide) return 'O-O-O';
    const upper = m.piece.toUpperCase();
    const pPrefix = upper === 'P' ? '' : upper;
    const cap = m.captured ? 'x' : '';
    const promo = m.promotion ? `=${m.promotion.toUpperCase()}` : '';
    return `${pPrefix}${m.from}${cap}${m.to}${promo}${m.isEnPassant ? ' e.p.' : ''}`;
  }

  /**
   * Perft node counter used for mathematical verification of move generation.
   */
  function perft(stateOrFen, depth) {
    const state = typeof stateOrFen === 'string' ? parseFEN(stateOrFen) : stateOrFen;
    if (depth <= 0) return 1;
    const moves = generateLegalMoves(state);
    if (depth === 1) return moves.length;
    let nodes = 0;
    for (const m of moves) {
      nodes += perft(m.nextState, depth - 1);
    }
    return nodes;
  }

  /**
   * Material evaluation (White - Black) + per-side totals & counts.
   */
  function evaluateMaterial(stateOrFen, useStandardBishop) {
    const state = typeof stateOrFen === 'string' ? parseFEN(stateOrFen) : stateOrFen;
    const table = useStandardBishop ? VALUES_STANDARD : VALUES_JEES;
    let white = 0;
    let black = 0;
    const counts = { P: 0, N: 0, B: 0, R: 0, Q: 0, K: 0, p: 0, n: 0, b: 0, r: 0, q: 0, k: 0 };

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = state.board[r][c];
        if (!p) continue;
        counts[p]++;
        if (isWhitePiece(p)) white += table[p] || 0;
        else black += table[p.toUpperCase()] || 0;
      }
    }

    return {
      white,
      black,
      balance: white - black,
      counts,
      bishopValue: table.B
    };
  }

  /**
   * Analyze position status: inCheck, legalMovesCount, isCheckmate, isStalemate.
   */
  function analyzePositionStatus(stateOrFen) {
    const state = typeof stateOrFen === 'string' ? parseFEN(stateOrFen) : stateOrFen;
    if (state.whiteKings !== 1 || state.blackKings !== 1) {
      return { inCheck: false, legalMoveCount: 0, isCheckmate: false, isStalemate: false, status: 'Invalid king count' };
    }
    const moves = generateLegalMoves(state);
    const inCheck = isInCheck(state.board, state.turn);
    const isCheckmate = inCheck && moves.length === 0;
    const isStalemate = !inCheck && moves.length === 0;
    let status = `${state.turn === 'w' ? 'White' : 'Black'} to move`;
    if (isCheckmate) status = `Checkmate (${state.turn === 'w' ? 'Black' : 'White'} wins)`;
    else if (isStalemate) status = 'Stalemate (draw)';
    else if (inCheck) status += ' (in check)';
    return { inCheck, legalMoveCount: moves.length, isCheckmate, isStalemate, status };
  }

  /**
   * Compute square-by-square diff and legal-transition audit between two FEN states.
   */
  function diffBoards(stateA, stateB) {
    const a = typeof stateA === 'string' ? parseFEN(stateA) : stateA;
    const b = typeof stateB === 'string' ? parseFEN(stateB) : stateB;

    const changes = [];
    const changedSet = new Set();

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const pA = a.board[r][c];
        const pB = b.board[r][c];
        if (pA !== pB) {
          const sq = sqToAlgebraic(r, c);
          changedSet.add(sq);
          let kind = 'replaced';
          if (pA === null && pB !== null) kind = 'added';
          else if (pA !== null && pB === null) kind = 'removed';
          changes.push({ square: sq, r, c, from: pA, to: pB, kind });
        }
      }
    }

    // Check if B's board placement matches a single legal move from A
    let matchedLegalMove = null;
    if (a.whiteKings === 1 && a.blackKings === 1) {
      const legal = generateLegalMoves(a);
      matchedLegalMove = legal.find((m) => m.nextState.placement === b.placement) || null;
    }

    const matA = evaluateMaterial(a);
    const matB = evaluateMaterial(b);
    const identical = changes.length === 0 && a.turn === b.turn && a.castling === b.castling && a.ep === b.ep;

    return {
      changes,
      changedSet,
      identical,
      matchedLegalMove,
      isSingleLegalStep: matchedLegalMove !== null,
      materialDelta: matB.balance - matA.balance,
      matA,
      matB
    };
  }

  /**
   * Sample variance (Bessel-corrected n-1 denominator).
   */
  function sampleVariance(xs) {
    const n = xs.length;
    if (n <= 1) return 0;
    const mean = xs.reduce((s, x) => s + x, 0) / n;
    let acc = 0;
    for (let i = 0; i < n; i++) {
      const d = xs[i] - mean;
      acc += d * d;
    }
    return acc / (n - 1);
  }

  /**
   * Honest Material-Trajectory Stability Metrics (originally named JEES Tension/Coherence/Collapse).
   * Explicitly operates strictly on material-balance deltas (not engine positional eval).
   */
  function computeTrajectoryMetrics(fens, threshold, useStandardBishop) {
    const T = Number.isFinite(Number(threshold)) ? Number(threshold) : 1.5;
    const evals = fens.map((f) => evaluateMaterial(f, useStandardBishop).balance);

    if (evals.length < 2) {
      return {
        valid: false,
        evals,
        diffs: [],
        tension: 0,
        tensionNorm: 0,
        coherence: 0,
        collapse: 0,
        theta: [0, 0, 0]
      };
    }

    const diffs = [];
    for (let i = 1; i < evals.length; i++) {
      diffs.push(evals[i] - evals[i - 1]);
    }
    const tension = diffs.reduce((s, d) => s + Math.abs(d), 0) / diffs.length;
    const varDiff = sampleVariance(diffs);
    const coherence = 1 / (1 + varDiff);
    const collapse = diffs.filter((d) => Math.abs(d) >= T).length / diffs.length;
    const tensionNorm = tension / (tension + 1.0);

    return {
      valid: true,
      evals,
      diffs,
      threshold: T,
      tension,
      tensionNorm,
      variance: varDiff,
      coherence,
      collapse,
      // Preserved legacy phase-mapping for backward compatibility (clearly labeled normalized index * π)
      theta: [tensionNorm * Math.PI, coherence * Math.PI, collapse * Math.PI]
    };
  }

  return {
    FILES,
    PIECE_GLYPHS,
    PIECE_NAMES,
    VALUES_JEES,
    VALUES_STANDARD,
    isWhitePiece,
    pieceColor,
    sqToAlgebraic,
    algebraicToSq,
    parseFEN,
    tryParseFEN,
    positionKey,
    buildFEN,
    computeAttackMaps,
    isSquareAttacked,
    isInCheck,
    applyMove,
    generateLegalMoves,
    perft,
    evaluateMaterial,
    analyzePositionStatus,
    diffBoards,
    sampleVariance,
    computeTrajectoryMetrics
  };
});
