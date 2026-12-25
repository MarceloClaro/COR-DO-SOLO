import GeoMakerProvas.Reservatorio

namespace GeoMaker

variable {K : Type*} [Field K] [LinearOrder K] [IsStrictOrderedRing K]

/-- Um dia da série: chuva e ET0 medidas, ou `none` quando faltam. -/
structure Dia (K : Type*) where
  chuva : Option K
  et0 : Option K

/-- O que a prova exige da função do dia `f et0 D` (água que falta no fim do dia). `Balanco.lean` e
`Evaporacao.lean` mostram que as duas funções do aplicativo cumprem todas as exigências. -/
structure PassoValido (L : K) (f : K → K → K) : Prop where
  capacidade : 0 ≤ L
  cresce : ∀ e, 0 ≤ e → ∀ D D', D ≤ D' → D' ≤ L → f e D ≤ f e D'
  perde : ∀ e, 0 ≤ e → ∀ D, D ≤ L → D ≤ f e D
  cabe : ∀ e D, f e D ≤ L
  aproxima : ∀ e, 0 ≤ e → ∀ D D', D ≤ D' → D' ≤ L → f e D' - f e D ≤ D' - D
  demanda : ∀ e e', 0 ≤ e → e ≤ e' → ∀ D, 0 ≤ D → D ≤ L → f e D ≤ f e' D

/-- Limite de baixo depois da chuva; sem chuva registrada, supõe que choveu o bastante para encher o solo. -/
def baixoAposChuva (chuva : Option K) (lo : K) : K := chuva.elim 0 (fun p => max (lo - p) 0)

/-- Limite de cima depois da chuva; sem chuva registrada, supõe que não choveu. -/
def altoAposChuva (chuva : Option K) (hi : K) : K := chuva.elim hi (fun p => max (hi - p) 0)

/-- Um dia da faixa, como em `propagarFaixa` de agua.js. Sem ET0, o limite de baixo supõe zero e o de cima, a
maior da série (`emax`). -/
def propagaDia (L emax : K) (f : K → K → K) (dobras : K → List K) (d : Dia K) (x : K × K) : K × K :=
  let l1 := baixoAposChuva d.chuva x.1
  let h1 := altoAposChuva d.chuva x.2
  let e := d.et0.getD emax
  let fx := extremos (f e) l1 h1 (dobras e)
  (limitar (if d.et0.isNone then l1 else fx.1) 0 L, limitar fx.2 0 L)

/-- A faixa depois de todos os dias. -/
def propagar (L emax : K) (f : K → K → K) (dobras : K → List K) (dias : List (Dia K)) (x : K × K) : K × K :=
  dias.foldl (fun x d => propagaDia L emax f dobras d x) x

/-- O dia de verdade no campo: a chuva `P` entra no começo do dia e a cultura retira água com a ET0 `e`. -/
def diaReal (f : K → K → K) (P e D : K) : K := f e (max (D - P) 0)

/-- O tempo que fez (`P`, `e`) combina com o que a série registrou naquele dia. -/
structure Combina (emax : K) (d : Dia K) (P e : K) : Prop where
  chuva : 0 ≤ P
  chuva_medida : ∀ p, d.chuva = some p → P = p
  et0 : 0 ≤ e
  et0_medida : ∀ x, d.et0 = some x → e = x
  et0_teto : d.et0 = none → e ≤ emax

/-- Uma história possível do solo: começa com falta de água `D0`, passa pelos dias e termina em `Df`. -/
inductive Historia (emax : K) (f : K → K → K) : List (Dia K) → K → K → Prop
  | fim (D : K) : Historia emax f [] D D
  | dia {d dias P e D Df} : Combina emax d P e → Historia emax f dias (diaReal f P e D) Df →
      Historia emax f (d :: dias) D Df

section
variable {L emax : K} {f : K → K → K} {dobras : K → List K}

/-- Depois da chuva, o estado real continua dentro da faixa. -/
lemma depois_da_chuva (hL : 0 ≤ L) {d : Dia K} {P e lo hi D : K} (hc : Combina emax d P e)
    (h0 : 0 ≤ lo) (h1 : lo ≤ D) (h2 : D ≤ hi) (h3 : hi ≤ L) :
    0 ≤ baixoAposChuva d.chuva lo ∧ baixoAposChuva d.chuva lo ≤ max (D - P) 0 ∧
      max (D - P) 0 ≤ altoAposChuva d.chuva hi ∧ altoAposChuva d.chuva hi ≤ L := by
  obtain ⟨hP, hPm, _, _, _⟩ := hc
  unfold baixoAposChuva altoAposChuva
  cases hq : d.chuva with
  | none =>
    simp only [Option.elim]
    exact ⟨le_rfl, le_max_right _ _, max_le (by linarith) (h0.trans (h1.trans h2)), h3⟩
  | some p =>
    have := hPm p hq
    subst this
    simp only [Option.elim]
    exact ⟨le_max_right _ _, max_le_max_right _ (by linarith), max_le_max_right _ (by linarith),
      max_le (by linarith) hL⟩

/-- Num dia, a faixa continua dentro do solo (de 0 a `L`) e contém o estado real. -/
lemma faixa_contem_dia (hf : PassoValido L f) {d : Dia K} {P e lo hi D : K} (hc : Combina emax d P e)
    (h0 : 0 ≤ lo) (h1 : lo ≤ D) (h2 : D ≤ hi) (h3 : hi ≤ L) :
    let y := propagaDia L emax f dobras d (lo, hi)
    0 ≤ y.1 ∧ y.1 ≤ diaReal f P e D ∧ diaReal f P e D ≤ y.2 ∧ y.2 ≤ L := by
  obtain ⟨a0, a1, a2, a3⟩ := depois_da_chuva hf.capacidade hc h0 h1 h2 h3
  obtain ⟨_, _, he, hem, het⟩ := hc
  simp only [propagaDia, diaReal]
  generalize baixoAposChuva d.chuva lo = l1 at a0 a1 ⊢
  generalize altoAposChuva d.chuva hi = h1' at a2 a3 ⊢
  have a4 : max (D - P) 0 ≤ L := a2.trans a3
  have a5 : (0 : K) ≤ max (D - P) 0 := le_max_right _ _
  have a6 : l1 ≤ h1' := a1.trans a2
  cases hq : d.et0 with
  | some x =>
    have := hem x hq
    subst this
    have hx := extremos_de_crescente a6 (fun u v _ huv hv => hf.cresce e he u v huv (hv.trans a3)) (dobras e)
    have b1 : f e l1 ≤ f e (max (D - P) 0) := hf.cresce e he _ _ a1 a4
    have b2 : f e (max (D - P) 0) ≤ f e h1' := hf.cresce e he _ _ a2 a3
    have b3 : 0 ≤ f e l1 := a0.trans (hf.perde e he _ (a6.trans a3))
    simp only [Option.getD_some, Option.isNone_some, Bool.false_eq_true, ite_false]
    rw [hx, limitar_dentro b3 (hf.cabe _ _), limitar_dentro (b3.trans (b1.trans b2)) (hf.cabe _ _)]
    exact ⟨b3, b1, b2, hf.cabe _ _⟩
  | none =>
    have hE : e ≤ emax := het hq
    have hE0 : 0 ≤ emax := he.trans hE
    have hx := extremos_de_crescente a6 (fun u v _ huv hv => hf.cresce emax hE0 u v huv (hv.trans a3)) (dobras emax)
    have b1 : l1 ≤ f e (max (D - P) 0) := a1.trans (hf.perde e he _ a4)
    have b2 : f e (max (D - P) 0) ≤ f emax h1' :=
      (hf.demanda e emax he hE _ a5 a4).trans (hf.cresce emax hE0 _ _ a2 a3)
    have b3 : 0 ≤ f emax h1' := a0.trans (a6.trans (hf.perde emax hE0 _ a3))
    simp only [Option.getD_none, Option.isNone_none, ite_true]
    rw [hx, limitar_dentro a0 (a6.trans a3), limitar_dentro b3 (hf.cabe _ _)]
    exact ⟨a0, b1, b2, hf.cabe _ _⟩

/-- **A faixa contém o estado real do solo.** Qualquer que fosse a umidade no começo da série e qualquer que
tenha sido a chuva ou a ET0 dos dias sem registro (esta, até a maior da série), a água que falta no fim está
entre os dois limites que o laudo mostra. -/
theorem faixa_contem_o_real (hf : PassoValido L f) {dias : List (Dia K)} {D0 Df lo hi : K}
    (h : Historia emax f dias D0 Df) (h0 : 0 ≤ lo) (h1 : lo ≤ D0) (h2 : D0 ≤ hi) (h3 : hi ≤ L) :
    (propagar L emax f dobras dias (lo, hi)).1 ≤ Df ∧ Df ≤ (propagar L emax f dobras dias (lo, hi)).2 := by
  induction h generalizing lo hi with
  | fim D => exact ⟨h1, h2⟩
  | dia hc _ ih =>
    obtain ⟨g0, g1, g2, g3⟩ := faixa_contem_dia (dobras := dobras) hf hc h0 h1 h2 h3
    simpa [propagar] using ih g0 g1 g2 g3

/-- Os limites da faixa ficam sempre entre zero e a capacidade do solo. -/
theorem faixa_dentro_do_solo (hf : PassoValido L f) {dias : List (Dia K)} {D0 Df lo hi : K}
    (h : Historia emax f dias D0 Df) (h0 : 0 ≤ lo) (h1 : lo ≤ D0) (h2 : D0 ≤ hi) (h3 : hi ≤ L) :
    0 ≤ (propagar L emax f dobras dias (lo, hi)).1 ∧ (propagar L emax f dobras dias (lo, hi)).2 ≤ L := by
  induction h generalizing lo hi with
  | fim D => exact ⟨h0, h3⟩
  | dia hc _ ih =>
    obtain ⟨g0, g1, g2, g3⟩ := faixa_contem_dia (dobras := dobras) hf hc h0 h1 h2 h3
    simpa [propagar] using ih g0 g1 g2 g3

/-- Dia com chuva e ET0 registradas e não negativas. -/
def Completo (d : Dia K) : Prop := ∃ P e, d.chuva = some P ∧ d.et0 = some e ∧ 0 ≤ P ∧ 0 ≤ e

/-- Num dia completo a faixa é exata: cada limite é o que aconteceria começando nele. -/
lemma faixa_exata_dia (hf : PassoValido L f) {d : Dia K} {P e lo hi : K} (hP : d.chuva = some P)
    (he : d.et0 = some e) (h0P : 0 ≤ P) (h0e : 0 ≤ e) (h1 : lo ≤ hi) (h3 : hi ≤ L) :
    propagaDia L emax f dobras d (lo, hi) = (diaReal f P e lo, diaReal f P e hi) := by
  have a1 : max (lo - P) 0 ≤ max (hi - P) 0 := max_le_max_right _ (by linarith)
  have a3 : max (hi - P) 0 ≤ L := max_le (by linarith) hf.capacidade
  have hx := extremos_de_crescente a1 (fun u v _ huv hv => hf.cresce e h0e u v huv (hv.trans a3)) (dobras e)
  have b3 : 0 ≤ f e (max (lo - P) 0) := (le_max_right _ _).trans (hf.perde e h0e _ (a1.trans a3))
  simp only [propagaDia, baixoAposChuva, altoAposChuva, hP, he, Option.elim, Option.getD_some, Option.isNone_some,
    Bool.false_eq_true, ite_false, diaReal]
  rw [hx, limitar_dentro b3 (hf.cabe _ _),
    limitar_dentro (b3.trans (hf.cresce e h0e _ _ a1 a3)) (hf.cabe _ _)]

/-- **A faixa é a menor possível.** Com todos os dias completos, os dois limites acontecem de verdade para
alguma umidade inicial: nenhum cálculo honesto daria uma faixa mais estreita com os mesmos dados. -/
theorem faixa_e_a_menor_possivel (hf : PassoValido L f) {dias : List (Dia K)} (hd : ∀ d ∈ dias, Completo d)
    {lo hi : K} (h0 : 0 ≤ lo) (h1 : lo ≤ hi) (h3 : hi ≤ L) :
    Historia emax f dias lo (propagar L emax f dobras dias (lo, hi)).1 ∧
      Historia emax f dias hi (propagar L emax f dobras dias (lo, hi)).2 := by
  induction dias generalizing lo hi with
  | nil => exact ⟨.fim lo, .fim hi⟩
  | cons d dias ih =>
    obtain ⟨P, e, hP, he, h0P, h0e⟩ := hd d (by simp)
    have hx := faixa_exata_dia (emax := emax) (dobras := dobras) hf hP he h0P h0e h1 h3
    have hc : Combina emax d P e :=
      ⟨h0P, fun p hp => by simpa [hP] using hp, h0e, fun x hx => by simpa [he] using hx, fun hn => by simp [he] at hn⟩
    have a1 : max (lo - P) 0 ≤ max (hi - P) 0 := max_le_max_right _ (by linarith)
    have a3 : max (hi - P) 0 ≤ L := max_le (by linarith) hf.capacidade
    have r0 : 0 ≤ diaReal f P e lo := (le_max_right _ _).trans (hf.perde e h0e _ (a1.trans a3))
    have r1 : diaReal f P e lo ≤ diaReal f P e hi := hf.cresce e h0e _ _ a1 a3
    have r3 : diaReal f P e hi ≤ L := hf.cabe _ _
    have := ih (fun d' h' => hd d' (by simp [h'])) r0 r1 r3
    simp only [propagar, List.foldl_cons, hx]
    exact ⟨.dia hc this.1, .dia hc this.2⟩

/-- **A dúvida nunca aumenta.** Com todos os dias completos, a largura da faixa no fim é no máximo a do começo:
o efeito da umidade inicial desconhecida só diminui com o tempo. -/
theorem faixa_nao_alarga (hf : PassoValido L f) {dias : List (Dia K)} (hd : ∀ d ∈ dias, Completo d)
    {lo hi : K} (h0 : 0 ≤ lo) (h1 : lo ≤ hi) (h3 : hi ≤ L) :
    (propagar L emax f dobras dias (lo, hi)).2 - (propagar L emax f dobras dias (lo, hi)).1 ≤ hi - lo := by
  induction dias generalizing lo hi with
  | nil => exact le_rfl
  | cons d dias ih =>
    obtain ⟨P, e, hP, he, h0P, h0e⟩ := hd d (by simp)
    have hx := faixa_exata_dia (emax := emax) (dobras := dobras) hf hP he h0P h0e h1 h3
    have a1 : max (lo - P) 0 ≤ max (hi - P) 0 := max_le_max_right _ (by linarith)
    have a3 : max (hi - P) 0 ≤ L := max_le (by linarith) hf.capacidade
    have r0 : 0 ≤ diaReal f P e lo := (le_max_right _ _).trans (hf.perde e h0e _ (a1.trans a3))
    have r1 : diaReal f P e lo ≤ diaReal f P e hi := hf.cresce e h0e _ _ a1 a3
    have r3 : diaReal f P e hi ≤ L := hf.cabe _ _
    have r4 : diaReal f P e hi - diaReal f P e lo ≤ hi - lo := by
      refine (hf.aproxima e h0e _ _ a1 a3).trans ?_
      rcases le_total (lo - P) 0 with u | u <;> rcases le_total (hi - P) 0 with v | v <;>
        simp only [max_eq_right, max_eq_left, u, v] <;> linarith
    have := ih (fun d' h' => hd d' (by simp [h'])) r0 r1 r3
    simp only [propagar, List.foldl_cons, hx] at this ⊢
    exact this.trans r4

end

/-! ### Quanto de água saiu (consumo da cultura ou evaporação do solo) -/

/-- Faixa da água que sai num dia, como `perda` em agua.js; sem ET0, o limite de baixo é zero. -/
def saidaDoDia (emax : K) (f : K → K → K) (dobras : K → List K) (d : Dia K) (x : K × K) : K × K :=
  let l1 := baixoAposChuva d.chuva x.1
  let h1 := altoAposChuva d.chuva x.2
  let e := d.et0.getD emax
  let r := extremos (fun D => f e D - D) l1 h1 (dobras e)
  (if d.et0.isNone then 0 else r.1, r.2)

/-- Faixa da água que saiu na série inteira: a soma das faixas dos dias. -/
def saidaTotal (L emax : K) (f : K → K → K) (dobras : K → List K) : List (Dia K) → K × K → K × K
  | [], _ => (0, 0)
  | d :: dias, x =>
    let s := saidaDoDia emax f dobras d x
    let r := saidaTotal L emax f dobras dias (propagaDia L emax f dobras d x)
    (s.1 + r.1, s.2 + r.2)

/-- Água que saiu de verdade numa história possível do solo. -/
inductive Saida (emax : K) (f : K → K → K) : List (Dia K) → K → K → Prop
  | fim (D : K) : Saida emax f [] D 0
  | dia {d dias P e D T} : Combina emax d P e → Saida emax f dias (diaReal f P e D) T →
      Saida emax f (d :: dias) D ((diaReal f P e D - max (D - P) 0) + T)

section
variable {L emax : K} {f : K → K → K} {dobras : K → List K}

/-- Num dia, a água que saiu de verdade está dentro da faixa calculada. -/
theorem saida_do_dia_contida (hf : PassoValido L f) {d : Dia K} {P e lo hi D : K} (hc : Combina emax d P e)
    (h0 : 0 ≤ lo) (h1 : lo ≤ D) (h2 : D ≤ hi) (h3 : hi ≤ L) :
    (saidaDoDia emax f dobras d (lo, hi)).1 ≤ diaReal f P e D - max (D - P) 0 ∧
      diaReal f P e D - max (D - P) 0 ≤ (saidaDoDia emax f dobras d (lo, hi)).2 := by
  have g := depois_da_chuva hf.capacidade hc h0 h1 h2 h3
  obtain ⟨_, _, he, hem, het⟩ := hc
  obtain ⟨a0, a1, a2, a3⟩ := g
  simp only [saidaDoDia, diaReal]
  generalize baixoAposChuva d.chuva lo = l1 at a0 a1 ⊢
  generalize altoAposChuva d.chuva hi = h1' at a2 a3 ⊢
  have a4 : max (D - P) 0 ≤ L := a2.trans a3
  have a5 : (0 : K) ≤ max (D - P) 0 := le_max_right _ _
  have a6 : l1 ≤ h1' := a1.trans a2
  cases hq : d.et0 with
  | some x =>
    have := hem x hq
    subst this
    have hx := extremos_de_decrescente (f := fun D => f e D - D) a6
      (fun u v _ huv hv => by have := hf.aproxima e he u v huv (hv.trans a3); linarith) (dobras e)
    simp only [Option.getD_some, Option.isNone_some, Bool.false_eq_true, ite_false, hx]
    have b1 := hf.aproxima e he _ _ a1 a4
    have b2 := hf.aproxima e he _ _ a2 a3
    constructor <;> linarith
  | none =>
    have hE0 : 0 ≤ emax := he.trans (het hq)
    have hx := extremos_de_decrescente (f := fun D => f emax D - D) a6
      (fun u v _ huv hv => by have := hf.aproxima emax hE0 u v huv (hv.trans a3); linarith) (dobras emax)
    simp only [Option.getD_none, Option.isNone_none, ite_true, hx]
    have b0 := hf.perde e he _ a4
    have b1 := hf.demanda e emax he (het hq) _ a5 a4
    have b2 := hf.aproxima emax hE0 _ _ a1 a4
    constructor <;> linarith

/-- **A faixa da evaporação (e do consumo da cultura) contém o valor real**: qualquer que fosse a umidade
inicial, a água que saiu na série inteira está entre os dois totais que o laudo mostra. -/
theorem saida_total_contida (hf : PassoValido L f) {dias : List (Dia K)} {D0 T lo hi : K}
    (h : Saida emax f dias D0 T) (h0 : 0 ≤ lo) (h1 : lo ≤ D0) (h2 : D0 ≤ hi) (h3 : hi ≤ L) :
    (saidaTotal L emax f dobras dias (lo, hi)).1 ≤ T ∧ T ≤ (saidaTotal L emax f dobras dias (lo, hi)).2 := by
  induction h generalizing lo hi with
  | fim D => exact ⟨le_rfl, le_rfl⟩
  | dia hc _ ih =>
    obtain ⟨g0, g1, g2, g3⟩ := faixa_contem_dia (dobras := dobras) hf hc h0 h1 h2 h3
    have s := saida_do_dia_contida (dobras := dobras) hf hc h0 h1 h2 h3
    have r := ih g0 g1 g2 g3
    simp only [saidaTotal]
    exact ⟨add_le_add s.1 r.1, add_le_add s.2 r.2⟩

end

/-- As três respostas do laudo. -/
inductive Acao | irrigar | aguardar | medir
  deriving DecidableEq, Repr

/-- `decisao` de agua.js: compara a faixa da água que falta com a água facilmente disponível (RAW). -/
def decisao (raw lo hi : K) : Acao := if raw ≤ lo then .irrigar else if hi < raw then .aguardar else .medir

section
variable {L emax raw : K} {f : K → K → K} {dobras : K → List K} {dias : List (Dia K)}

/-- **"Irrigar" vale para toda umidade inicial**: em qualquer história possível, a água que falta já chegou à RAW. -/
theorem irrigar_vale_sempre (hf : PassoValido L f) {D0 Df : K}
    (hd : decisao raw (propagar L emax f dobras dias (0, L)).1 (propagar L emax f dobras dias (0, L)).2 = .irrigar)
    (h : Historia emax f dias D0 Df) (h1 : 0 ≤ D0) (h2 : D0 ≤ L) : raw ≤ Df := by
  have hc := faixa_contem_o_real (dobras := dobras) hf h le_rfl h1 h2 le_rfl
  unfold decisao at hd
  split_ifs at hd with u v
  exact u.trans hc.1

/-- **"Aguardar" vale para toda umidade inicial**: em qualquer história possível, ainda há água fácil no solo. -/
theorem aguardar_vale_sempre (hf : PassoValido L f) {D0 Df : K}
    (hd : decisao raw (propagar L emax f dobras dias (0, L)).1 (propagar L emax f dobras dias (0, L)).2 = .aguardar)
    (h : Historia emax f dias D0 Df) (h1 : 0 ≤ D0) (h2 : D0 ≤ L) : Df < raw := by
  have hc := faixa_contem_o_real (dobras := dobras) hf h le_rfl h1 h2 le_rfl
  unfold decisao at hd
  split_ifs at hd with u v
  exact hc.2.trans_lt v

/-- **O laudo só pede para medir quando é preciso**: com os dias completos, existem duas umidades iniciais
possíveis que levam a decisões opostas, e só a medida no campo separa as duas. -/
theorem medir_so_quando_preciso (hf : PassoValido L f) (hc : ∀ d ∈ dias, Completo d)
    (hd : decisao raw (propagar L emax f dobras dias (0, L)).1 (propagar L emax f dobras dias (0, L)).2 = .medir) :
    ∃ D0 D0' Df Df', 0 ≤ D0 ∧ D0' ≤ L ∧ Historia emax f dias D0 Df ∧ Historia emax f dias D0' Df' ∧
      Df < raw ∧ raw ≤ Df' := by
  have h := faixa_e_a_menor_possivel (emax := emax) (dobras := dobras) hf hc le_rfl hf.capacidade le_rfl
  unfold decisao at hd
  split_ifs at hd with u v
  exact ⟨0, L, _, _, le_rfl, le_rfl, h.1, h.2, not_le.mp u, not_lt.mp v⟩

end

end GeoMaker
