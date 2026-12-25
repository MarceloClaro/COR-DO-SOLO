/-
Executa, com frações exatas, as mesmas definições usadas nos teoremas. O programa `ferramentas/conferir_provas.py`
manda os casos pela entrada padrão (um por linha, campos separados por `;`, números como `numerador/denominador`,
dado ausente como `-`) e compara a saída com a do aplicativo. A saída é o número × 10³⁰, truncado para inteiro.
-/
import GeoMakerProvas

open GeoMaker

def ler (s : String) : ℚ :=
  match s.splitOn "/" with
  | [n, d] => (n.toInt!) / (d.toNat! : ℚ)
  | _ => (s.toInt! : ℚ)

def lerOpcao (s : String) : Option ℚ := if s == "-" then none else some (ler s)
def escrever (x : ℚ) : String := toString (x * 10 ^ 30).floor
def escreverPar (x : ℚ × ℚ) : String := escrever x.1 ++ ":" ++ escrever x.2
def lista (s : String) : List String := if s.isEmpty then [] else s.splitOn ","

def dia (s : String) : Dia ℚ :=
  match s.splitOn ":" with
  | [p, e] => ⟨lerOpcao p, lerOpcao e⟩
  | _ => ⟨none, none⟩

/-- A fração p do dia: a da tabela com o fator da textura ou, sem a da tabela (`-`), a fixa. -/
def regra (tabela valor : String) : ℚ → ℚ := if tabela == "-" then fun _ => ler valor else fracaoP (ler tabela) (ler valor)

def par (s : String) : ℚ × ℚ :=
  match s.splitOn ":" with
  | [p, e] => (ler p, ler e)
  | _ => (0, 0)

/-- Todos os dias, e não só o último: a faixa da água que falta e a da água que saiu. -/
def cadaDia (L emax : ℚ) (f : ℚ → ℚ → ℚ) (dobras : ℚ → List ℚ) (dias : List (Dia ℚ)) : String :=
  let r := dias.foldl (fun (acc : (ℚ × ℚ) × List String) d =>
    let y := propagaDia L emax f dobras d acc.1
    (y, (escreverPar y ++ ":" ++ escreverPar (saidaDoDia emax f dobras d acc.1)) :: acc.2)) ((0, L), [])
  ",".intercalate r.2.reverse

def letra : Classe → Char
  | .sand => 'a' | .loamySand => 'b' | .sandyLoam => 'c' | .loam => 'd' | .siltLoam => 'e' | .silt => 'f'
  | .sandyClayLoam => 'g' | .clayLoam => 'h' | .siltyClayLoam => 'i' | .sandyClay => 'j' | .siltyClay => 'k'
  | .clay => 'l'

/-- Classe textural de toda composição em passos de 100/n %: areia por fora, silte por dentro. -/
def grade (n : ℕ) : String := Id.run do
  let mut s := ""
  for a in [0:n + 1] do
    for b in [0:n - a + 1] do
      s := s.push (letra (classe (100 * a / n : ℚ) (100 * b / n) (100 * (n - a - b : ℕ) / n)))
  return s

def rodar (c : List String) : String :=
  match c with
  | ["fracaoP", a, f, e] => escrever (fracaoP (ler a) (ler f) (ler e))
  | ["pDoLimiar", a, cc, pmp] => escrever (pDoLimiar (ler a) (ler cc) (ler pmp))
  | ["balanco", taw, kc, a, f, emax, dias] =>
    let L := ler taw
    cadaDia L (ler emax) (balanco L (ler kc) (regra a f)) (dobrasBalanco L (ler kc) (regra a f)) ((lista dias).map dia)
  | ["evaporacao", tew, rew, kcb, kcmax, few, emax, dias] =>
    let L := ler tew
    cadaDia L (ler emax) (evaporacao L (ler rew) (ler kcb) (ler kcmax) (ler few))
      (dobrasEvaporacao L (ler rew) (ler kcb) (ler kcmax) (ler few)) ((lista dias).map dia)
  | ["evaporacaoFaixa", tmin, tmax, rmin, rmax, kcb, kcmax, few, emax, dias] =>
    let v := (lista dias).map dia
    let corte := v.length - 7
    let faixa (f : ℚ → ℚ → ℚ → ℚ → ℚ → ℚ → ℚ → ℚ × ℚ) : String := escreverPar
      (f (ler tmin) (ler tmax) (ler rmin) (ler rmax) (ler kcmax - ler kcb) (ler few * ler kcmax) (ler emax))
    faixa (fun a b c d k t e => faixaTotal a b c d k t e v) ++ ":" ++
      faixa (fun a b c d k t e => faixaFim a b c d k t e (v.take corte) (v.drop corte))
  | ["decisao", raw, lo, hi] =>
    match decisao (ler raw) (ler lo) (ler hi) with | .irrigar => "irrigar" | .aguardar => "aguardar" | .medir => "medir"
  | ["manejo", taw, kc, a, f, dias] =>
    let s := manejo (ler taw) (ler kc) (regra a f) ((lista dias).map par)
    ",".intercalate ([s.falta, s.irrigacao, s.drenagem, s.consumo, s.chuva].map escrever)
  | ["grade", n] => grade n.toNat!
  | ["baseAD", a, s, c] => escrever (baseAD (ler a) (ler s) (ler c))
  | ["lixiviacao", w, e] => escrever (lixiviacao (ler w) (ler e))
  | ["comLixiviacao", e, l] => escrever (comLixiviacao (ler e) (ler l))
  | ["bruta", l, e] => escrever (bruta (ler l) (ler e))
  | ["rendimento", b, l, e] => escrever (rendimento (ler b) (ler l) (ler e))
  | ["necessidade", e, p] => escrever (necessidade (ler e) (ler p))
  | ["calagem", t, v1, v2, p, h] => escrever (calagem (ler t) (ler v1) (ler v2) (ler p) (ler h))
  | ["calagemAluminio", areia, v, t, m, k, porMg, alvo, p] =>
    let s := ler v * ler t / 100
    let al := aluminio (ler m) s
    let cm := max 0 (s - ler k * ler porMg)
    escreverPar (al, cm) ++ ":" ++ escrever (calagemAluminio (areia == "1") al cm (ler alvo) (ler p))
  | ["et0", d, g, rn, gs, t, u, es, ea] =>
    escrever (et0 (ler d) (ler g) (ler rn) (ler gs) (ler t) (ler u) (ler es) (ler ea))
  | ["et0Corrigida", d, g, rn, gs, t, u, es, ea, k] =>
    escrever (ler k * et0 (ler d) (ler g) (ler rn) (ler gs) (ler t) (ler u) (ler es) (ler ea))
  | ["mediaEstacoes", d0, v] => escrever (mediaEstacoes (ler d0) ((lista v).map par))
  | ["concentracao", v] =>
    let w := (lista v).map ler
    escrever (concentracao (Finset.range w.length) (fun i => w.getD i 0))
  | ["probabilidades", v] =>
    let w := (lista v).map ler
    ",".intercalate ((List.range w.length).map
      (fun i => escrever (probabilidade (Finset.range w.length) (fun j => w.getD j 0) i)))
  | _ => "erro: " ++ ";".intercalate c

partial def linhas (h : IO.FS.Stream) : IO Unit := do
  let l ← h.getLine
  if l.isEmpty then return
  IO.println (rodar (l.trimAscii.toString.splitOn ";"))
  linhas h

def main : IO Unit := do linhas (← IO.getStdin)
