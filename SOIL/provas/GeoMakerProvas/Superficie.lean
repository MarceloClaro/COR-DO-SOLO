import GeoMakerProvas.Evaporacao

namespace GeoMaker

variable {K : Type*} [Field K] [LinearOrder K] [IsStrictOrderedRing K]

/-! ### Evaporação garantida para toda a faixa da textura

A FAO dá a REW e a TEW de cada textura em faixas. Aqui `w` é a água que a camada ainda pode perder: a TEW menos a
que falta (De). `k` é Kc,max − Kcb, `teto` é few × Kc,max e `queda` é TEW − REW. -/

/-- Evaporação de um dia, como em `caminhoSuperficie` de agua.js. Com `queda` ≤ 0 nada freia a perda. -/
def sai (queda k teto e w : K) : K :=
  min w (min ((if 0 < queda then min 1 (w / queda) else 1) * k) teto * e)

/-- Os dias de um caminho (chuva e ET0 de cada um): a água que sobra no fim e a que evaporou. -/
def caminho (cap queda k teto : K) : List (K × K) → K → K × K
  | [], w => (w, 0)
  | d :: ds, w =>
    let w1 := min cap (w + d.1)
    let s := sai queda k teto d.2 w1
    let r := caminho cap queda k teto ds (w1 - s)
    (r.1, s + r.2)

/-- A série com os dias sem registro trocados pela chuva `p` e pela ET0 `e`. -/
def completar (p e : K) (dias : List (Dia K)) : List (K × K) :=
  dias.map (fun d => (d.chuva.getD p, d.et0.getD e))

/-- `evaporacaoFaixa` de agua.js, série inteira: os dois limites da água evaporada. -/
def faixaTotal (tmin tmax rmin rmax k teto emax : K) (dias : List (Dia K)) : K × K :=
  ((caminho tmin (tmax - rmin) k teto (completar 0 0 dias) 0).2,
    (caminho tmax (tmax - rmax) k teto (completar tmax emax dias) tmax).2)

/-- `evaporacaoFaixa` de agua.js, últimos dias (`ult`), que começam com a água que os anteriores deixaram. -/
def faixaFim (tmin tmax rmin rmax k teto emax : K) (antes ult : List (Dia K)) : K × K :=
  ((caminho tmin (tmax - rmin) k teto (completar 0 0 ult) 0).2,
    (caminho tmax (tmin - rmax) k teto (completar tmax emax ult)
      (caminho tmax (tmax - rmin) k teto (completar tmax 0 antes) tmax).1).2)

lemma sai_entre {q k t e w : K} (hk : 0 ≤ k) (ht : 0 ≤ t) (he : 0 ≤ e) (hw : 0 ≤ w) :
    0 ≤ sai q k t e w ∧ sai q k t e w ≤ w := by
  refine ⟨le_min hw (mul_nonneg (le_min (mul_nonneg ?_ hk) ht) he), min_le_left _ _⟩
  split_ifs with h
  · exact le_min zero_le_one (div_nonneg hw h.le)
  · exact zero_le_one

/-- Os três tetos da evaporação do dia: a energia do solo molhado, a do solo exposto e a do solo que seca. -/
lemma sai_ate {q k t e w : K} (hk : 0 ≤ k) (he : 0 ≤ e) :
    sai q k t e w ≤ t * e ∧ sai q k t e w ≤ k * e ∧ (0 < q → sai q k t e w ≤ k * e / q * w) := by
  have b : sai q k t e w ≤ min ((if 0 < q then min 1 (w / q) else 1) * k) t * e := min_le_right _ _
  have c1 : (if 0 < q then min 1 (w / q) else 1) ≤ (1 : K) := by
    split_ifs
    · exact min_le_left _ _
    · exact le_rfl
  refine ⟨b.trans (mul_le_mul_of_nonneg_right (min_le_right _ _) he),
    b.trans (mul_le_mul_of_nonneg_right ((min_le_left _ _).trans ?_) he), fun hq => b.trans ?_⟩
  · simpa using mul_le_mul_of_nonneg_right c1 hk
  · rw [ite_eq_left hq]
    calc min (min 1 (w / q) * k) t * e ≤ w / q * k * e :=
          mul_le_mul_of_nonneg_right ((min_le_left _ _).trans
            (mul_le_mul_of_nonneg_right (min_le_right _ _) hk)) he
      _ = k * e / q * w := by ring

/-- Quem já evaporou mais e tem mais água somada continua à frente no fim do dia. -/
lemma soma_cresce {q1 q2 k t e1 e2 w1 w2 S1 S2 : K} (hk : 0 ≤ k) (ht : 0 ≤ t) (he : 0 ≤ e1) (hee : e1 ≤ e2)
    (hq : q2 ≤ q1) (hw1 : 0 ≤ w1) (hw2 : 0 ≤ w2) (hS : S1 ≤ S2) (hX : S1 + w1 ≤ S2 + w2) :
    S1 + sai q1 k t e1 w1 ≤ S2 + sai q2 k t e2 w2 := by
  have h2 : 0 ≤ e2 := he.trans hee
  obtain ⟨a1, a2, a3⟩ := sai_ate (q := q1) (t := t) (w := w1) hk he
  have a0 := (sai_entre (q := q1) hk ht he hw1).2
  have ke : k * e1 ≤ k * e2 := mul_le_mul_of_nonneg_left hee hk
  have te : t * e1 ≤ t * e2 := mul_le_mul_of_nonneg_left hee ht
  suffices h : S1 + sai q1 k t e1 w1 - S2 ≤ sai q2 k t e2 w2 by linarith
  refine le_min (by linarith) ?_
  rcases le_total ((if 0 < q2 then min 1 (w2 / q2) else 1) * k) t with m | m
  · rw [min_eq_left m]
    split_ifs with hq2
    · rcases le_total 1 (w2 / q2) with n | n
      · rw [min_eq_left n]
        linarith
      · rw [min_eq_right n]
        have hq1 : 0 < q1 := hq2.trans_le hq
        have c : k * e1 / q1 ≤ k * e2 / q2 := div_le_div₀ (mul_nonneg hk h2) ke hq2 hq
        have c0 : 0 ≤ k * e2 / q2 := div_nonneg (mul_nonneg hk h2) hq2.le
        have r : w2 / q2 * k * e2 = k * e2 / q2 * w2 := by ring
        rw [r]
        have a4 := (a3 hq1).trans (mul_le_mul_of_nonneg_right c hw1)
        rcases le_total 1 (k * e2 / q2) with u | u
        · nlinarith [mul_le_mul_of_nonneg_right u hw2]
        · nlinarith [mul_nonneg c0 (sub_nonneg.mpr hX), mul_nonneg (sub_nonneg.mpr u) (sub_nonneg.mpr hS)]
    · linarith
  · rw [min_eq_right m]
    linarith

/-- Quem começa o dia com mais água e menos demanda termina com mais água. -/
lemma resto_cresce {q1 q2 k t e1 e2 w1 w2 : K} (hk : 0 ≤ k) (ht : 0 ≤ t) (he : 0 ≤ e2) (hee : e2 ≤ e1)
    (hq1 : 0 < q1) (hq : q1 ≤ q2) (hw1 : 0 ≤ w1) (hw : w1 ≤ w2) :
    w1 - sai q1 k t e1 w1 ≤ w2 - sai q2 k t e2 w2 := by
  have hw2 := hw1.trans hw
  have h1 : 0 ≤ e1 := he.trans hee
  obtain ⟨a1, a2, a3⟩ := sai_ate (q := q2) (t := t) (w := w2) hk he
  have a0 := (sai_entre (q := q2) hk ht he hw2).2
  have ke : k * e2 ≤ k * e1 := mul_le_mul_of_nonneg_left hee hk
  have te : t * e2 ≤ t * e1 := mul_le_mul_of_nonneg_left hee ht
  suffices h : sai q2 k t e2 w2 - (w2 - w1) ≤ sai q1 k t e1 w1 by linarith
  refine le_min (by linarith) ?_
  rw [ite_eq_left hq1]
  rcases le_total (min 1 (w1 / q1) * k) t with m | m
  · rw [min_eq_left m]
    rcases le_total 1 (w1 / q1) with n | n
    · rw [min_eq_left n]
      linarith
    · rw [min_eq_right n]
      have c : k * e2 / q2 ≤ k * e1 / q1 := div_le_div₀ (mul_nonneg hk h1) ke hq1 hq
      have r : w1 / q1 * k * e1 = k * e1 / q1 * w1 := by ring
      rw [r]
      have a4 := (a3 (hq1.trans_le hq)).trans (mul_le_mul_of_nonneg_right c hw2)
      rcases le_total 1 (k * e1 / q1) with u | u
      · nlinarith [mul_le_mul_of_nonneg_right u hw1]
      · nlinarith [mul_nonneg (sub_nonneg.mpr u) (sub_nonneg.mpr hw)]
  · rw [min_eq_right m]
    linarith

/-- O dia `b` tem pelo menos a chuva do dia `a` (ou o bastante para encher a camada). -/
def Chove (cap : K) (a b : K × K) : Prop := 0 ≤ a.1 ∧ 0 ≤ b.1 ∧ (a.1 ≤ b.1 ∨ cap ≤ b.1)

/-- Mais água, mais chuva, mais demanda e uma camada que freia menos: evapora mais. -/
theorem total_cresce {c1 c2 q1 q2 k t : K} (hk : 0 ≤ k) (ht : 0 ≤ t) (h0 : 0 ≤ c1) (hc : c1 ≤ c2) (hq : q2 ≤ q1)
    {l1 l2 : List (K × K)} (h : List.Forall₂ (fun a b => Chove c2 a b ∧ 0 ≤ a.2 ∧ a.2 ≤ b.2) l1 l2) :
    ∀ {w1 w2 S1 S2 : K}, 0 ≤ w1 → 0 ≤ w2 → S1 ≤ S2 → S1 + w1 ≤ S2 + w2 →
      S1 + (caminho c1 q1 k t l1 w1).2 ≤ S2 + (caminho c2 q2 k t l2 w2).2 := by
  induction h with
  | nil =>
    intro w1 w2 S1 S2 _ _ hS _
    simpa [caminho] using hS
  | @cons a b l1 l2 hd _ ih =>
    intro w1 w2 S1 S2 hw1 hw2 hS hX
    obtain ⟨⟨p0, p1, p2⟩, e0, e1⟩ := hd
    have m1 : 0 ≤ min c1 (w1 + a.1) := le_min h0 (by linarith)
    have m2 : 0 ≤ min c2 (w2 + b.1) := le_min (h0.trans hc) (by linarith)
    have hX' : S1 + min c1 (w1 + a.1) ≤ S2 + min c2 (w2 + b.1) := by
      rcases p2 with p | p
      · rw [← min_add_add_left, ← min_add_add_left]
        exact min_le_min (by linarith) (by linarith)
      · rw [min_eq_left (by linarith : c2 ≤ w2 + b.1)]
        linarith [min_le_left c1 (w1 + a.1)]
    have s := soma_cresce hk ht e0 e1 hq m1 m2 hS hX'
    have s1 := (sai_entre (q := q1) hk ht e0 m1).2
    have s2 := (sai_entre (q := q2) hk ht (e0.trans e1) m2).2
    have r := ih (sub_nonneg.mpr s1) (sub_nonneg.mpr s2) s (by linarith)
    simp only [caminho]
    linarith

/-- Mais água, mais chuva, menos demanda e uma camada maior que freia mais: sobra mais água. -/
theorem resto_do_caminho {c1 c2 q1 q2 k t : K} (hk : 0 ≤ k) (ht : 0 ≤ t) (h0 : 0 ≤ c1) (hc : c1 ≤ c2) (hq1 : 0 < q1)
    (hq : q1 ≤ q2) {l1 l2 : List (K × K)}
    (h : List.Forall₂ (fun a b => Chove c2 a b ∧ 0 ≤ b.2 ∧ b.2 ≤ a.2) l1 l2) :
    ∀ {w1 w2 : K}, 0 ≤ w1 → w1 ≤ w2 → (caminho c1 q1 k t l1 w1).1 ≤ (caminho c2 q2 k t l2 w2).1 := by
  induction h with
  | nil =>
    intro w1 w2 _ hw
    simpa [caminho] using hw
  | @cons a b l1 l2 hd _ ih =>
    intro w1 w2 hw1 hw
    obtain ⟨⟨p0, p1, p2⟩, e0, e1⟩ := hd
    have m1 : 0 ≤ min c1 (w1 + a.1) := le_min h0 (by linarith)
    have m : min c1 (w1 + a.1) ≤ min c2 (w2 + b.1) := by
      rcases p2 with p | p
      · exact min_le_min hc (by linarith)
      · rw [min_eq_left (by linarith : c2 ≤ w2 + b.1)]
        exact (min_le_left _ _).trans hc
    have s1 := (sai_entre (q := q1) hk ht (e0.trans e1) m1).2
    simpa only [caminho] using ih (sub_nonneg.mpr s1) (resto_cresce hk ht e0 e1 hq1 hq m1 m)

/-- Com a mesma água perdida (`D`), a camada de TEW e REW maiores evapora mais no dia. -/
lemma sai_cresce_na_textura {T T' R R' k t e D : K} (hk : 0 ≤ k) (he : 0 ≤ e) (h : R < T) (h' : R' < T')
    (hT : T ≤ T') (hR : R ≤ R') (hD : D ≤ T) : sai (T - R) k t e (T - D) ≤ sai (T' - R') k t e (T' - D) := by
  have q : 0 < T - R := sub_pos.mpr h
  have q' : 0 < T' - R' := sub_pos.mpr h'
  unfold sai
  rw [ite_eq_left q, ite_eq_left q']
  refine min_le_min (by linarith) (mul_le_mul_of_nonneg_right (min_le_min_right _ (mul_le_mul_of_nonneg_right ?_ hk)) he)
  rcases le_total D R' with u | u
  · rw [min_eq_left ((one_le_div q').mpr (by linarith))]
    exact min_le_left _ _
  · refine min_le_min_left _ ((div_le_div_iff₀ q q').mpr ?_)
    nlinarith [mul_nonneg (sub_nonneg.mpr hD) (sub_nonneg.mpr hR), mul_nonneg (sub_nonneg.mpr hT) (sub_nonneg.mpr u),
      mul_nonneg (sub_nonneg.mpr hT) (sub_nonneg.mpr hR)]

/-- Com a mesma série, a camada de TEW e REW maiores evapora mais no total. `T - w` é a água que falta. -/
theorem total_cresce_na_textura {T T' R R' k t : K} (hk : 0 ≤ k) (ht : 0 ≤ t) (h0 : 0 ≤ T) (h : R < T) (h' : R' < T')
    (hT : T ≤ T') (hR : R ≤ R') {l : List (K × K)} (hl : ∀ d ∈ l, 0 ≤ d.1 ∧ 0 ≤ d.2) :
    ∀ {w1 w2 S1 S2 : K}, 0 ≤ w1 → w1 ≤ T → 0 ≤ w2 → w2 ≤ T' → T - w1 ≤ T' - w2 →
      S1 - (T - w1) ≤ S2 - (T' - w2) →
      S1 + (caminho T (T - R) k t l w1).2 ≤ S2 + (caminho T' (T' - R') k t l w2).2 := by
  induction l with
  | nil =>
    intro w1 w2 S1 S2 _ _ _ _ hD hV
    simp only [caminho]
    linarith
  | cons d l ih =>
    intro w1 w2 S1 S2 hw1 hT1 hw2 hT2 hD hV
    obtain ⟨hp, he⟩ := hl d (by simp)
    have m1 : 0 ≤ min T (w1 + d.1) := le_min h0 (by linarith)
    have m2 : 0 ≤ min T' (w2 + d.1) := le_min (h0.trans hT) (by linarith)
    have n1 : min T (w1 + d.1) ≤ T := min_le_left _ _
    have n2 : min T' (w2 + d.1) ≤ T' := min_le_left _ _
    -- depois da chuva, a água que falta e a já reposta mantêm a ordem
    have hD' : T - min T (w1 + d.1) ≤ T' - min T' (w2 + d.1) := by
      rcases le_total T (w1 + d.1) with u | u <;> rcases le_total T' (w2 + d.1) with v | v <;>
        simp only [min_eq_left, min_eq_right, u, v] <;> linarith
    have hV' : S1 - (T - min T (w1 + d.1)) ≤ S2 - (T' - min T' (w2 + d.1)) := by
      rcases le_total T (w1 + d.1) with u | u <;> rcases le_total T' (w2 + d.1) with v | v <;>
        simp only [min_eq_left, min_eq_right, u, v] <;> linarith
    simp only [caminho]
    generalize min T (w1 + d.1) = a at m1 n1 hD' hV' ⊢
    generalize min T' (w2 + d.1) = b at m2 n2 hD' hV' ⊢
    have s1 := sai_entre (q := T - R) (e := d.2) hk ht he m1
    have s2 := sai_entre (q := T' - R') (e := d.2) hk ht he m2
    have x := sai_cresce_na_textura (t := t) (e := d.2) (D := T - a) hk he h h' hT hR (by linarith)
    have y := soma_cresce (q1 := T' - R') (q2 := T' - R') (t := t) (w1 := T' - (T - a)) (w2 := b) (S1 := T - a)
      (S2 := T' - b) hk ht he le_rfl le_rfl (by linarith) m2 hD' (by linarith)
    rw [sub_sub_cancel] at x
    have r := ih (fun d' hd' => hl d' (by simp [hd'])) (w1 := a - sai (T - R) k t d.2 a)
      (w2 := b - sai (T' - R') k t d.2 b) (S1 := S1 + sai (T - R) k t d.2 a) (S2 := S2 + sai (T' - R') k t d.2 b)
      (by linarith) (by linarith) (by linarith) (by linarith) (by linarith) (by linarith)
    linarith

/-! ### Do solo de verdade ao caminho calculado -/

/-- A evaporação do dia, escrita com a água que ainda há: é a mesma de `evaporacaoIntervalo`. -/
lemma evaporacao_e_sai {T R : K} (h : R < T) (kcb kcmax few e D : K) :
    evaporacao T R kcb kcmax few e D - D = sai (T - R) (kcmax - kcb) (few * kcmax) e (T - D) := by
  have q : 0 < T - R := sub_pos.mpr h
  have kr : (if D ≤ R then 1 else (T - D) / (T - R)) = min 1 ((T - D) / (T - R)) := by
    split_ifs with u
    · exact (min_eq_left ((one_le_div q).mpr (by linarith))).symm
    · push Not at u
      exact (min_eq_right ((div_le_one q).mpr (by linarith))).symm
  unfold evaporacao sai
  rw [kr, ite_eq_left q, ← min_sub_sub_right, add_sub_cancel_left]

/-- Depois da chuva, a água que ainda há é a de antes mais a chuva, até a TEW. -/
lemma agua_depois_da_chuva (T P D : K) : T - max (D - P) 0 = min T (T - D + P) := by
  rcases le_total (D - P) 0 with u | u
  · rw [max_eq_right u, min_eq_left (by linarith), sub_zero]
  · rw [max_eq_left u, min_eq_right (by linarith)]
    ring

section
variable {emax T R kcb kcmax few : K}

/-- O tempo que fez (chuva e ET0 de cada dia) em qualquer história do solo. -/
abbrev TempoReal (emax : K) (dias : List (Dia K)) (l : List (K × K)) : Prop :=
  List.Forall₂ (fun d x => Combina emax d x.1 x.2) dias l

/-- Toda história possível da camada é um caminho com o tempo que fez. -/
lemma historia_e_caminho (h : R < T) {dias : List (Dia K)} {D Df : K}
    (hs : Historia emax (evaporacao T R kcb kcmax few) dias D Df) :
    ∃ l, TempoReal emax dias l ∧ (caminho T (T - R) (kcmax - kcb) (few * kcmax) l (T - D)).1 = T - Df := by
  induction hs with
  | fim D => exact ⟨[], .nil, rfl⟩
  | @dia d dias P e D Df hc _ ih =>
    obtain ⟨l, hl, hr⟩ := ih
    refine ⟨(P, e) :: l, .cons hc hl, ?_⟩
    simp only [caminho, ← agua_depois_da_chuva, ← evaporacao_e_sai h]
    rw [← hr]
    congr 2
    simp only [diaReal]
    ring

/-- Toda evaporação possível é a de um caminho com o tempo que fez. -/
lemma saida_e_caminho (h : R < T) {dias : List (Dia K)} {D V : K}
    (hs : Saida emax (evaporacao T R kcb kcmax few) dias D V) :
    ∃ l, TempoReal emax dias l ∧ (caminho T (T - R) (kcmax - kcb) (few * kcmax) l (T - D)).2 = V := by
  induction hs with
  | fim D => exact ⟨[], .nil, rfl⟩
  | @dia d dias P e D V hc _ ih =>
    obtain ⟨l, hl, hr⟩ := ih
    refine ⟨(P, e) :: l, .cons hc hl, ?_⟩
    simp only [caminho, ← agua_depois_da_chuva, ← evaporacao_e_sai h]
    rw [← hr]
    simp only [diaReal]
    congr 3
    ring

omit [Field K] [LinearOrder K] [IsStrictOrderedRing K] in
/-- Num dia da série, vale o que foi medido ou, sem registro, o que se supôs (`y`). -/
lemma medido_ou_suposto {o : Option K} {x : K} (h : ∀ p, o = some p → x = p) (y : K) :
    o.getD y = x ∨ o = none ∧ o.getD y = y := by
  cases o with
  | none => exact .inr ⟨rfl, rfl⟩
  | some p => exact .inl (h p rfl).symm

/-- O tempo que fez tem pelo menos a chuva e a ET0 da série com zero nos dias sem registro. -/
lemma tempo_minimo {cap : K} {dias : List (Dia K)} {l : List (K × K)} (h : TempoReal emax dias l) :
    List.Forall₂ (fun a b => Chove cap a b ∧ 0 ≤ a.2 ∧ a.2 ≤ b.2) (completar 0 0 dias) l := by
  induction h with
  | nil => exact .nil
  | @cons d x dias l hc _ ih =>
    obtain ⟨a, b, c, e, _⟩ := hc
    refine .cons ?_ ih
    simp only [Chove]
    rcases medido_ou_suposto b 0 with u | ⟨_, u⟩ <;> rcases medido_ou_suposto e 0 with v | ⟨_, v⟩ <;> rw [u, v] <;>
      exact ⟨⟨by linarith, a, .inl (by linarith)⟩, by linarith, by linarith⟩

omit [IsStrictOrderedRing K] in
/-- E no máximo a da série com a camada cheia e a maior ET0 nos dias sem registro. -/
lemma tempo_maximo {cap p : K} (hp : cap ≤ p) (h0 : 0 ≤ p) {dias : List (Dia K)} {l : List (K × K)}
    (h : TempoReal emax dias l) :
    List.Forall₂ (fun a b => Chove cap a b ∧ 0 ≤ a.2 ∧ a.2 ≤ b.2) l (completar p emax dias) := by
  induction h with
  | nil => exact .nil
  | @cons d x dias l hc _ ih =>
    obtain ⟨a, b, c, e, f⟩ := hc
    refine .cons ?_ ih
    simp only [Chove]
    have t : x.2 ≤ d.et0.getD emax := by
      rcases medido_ou_suposto e emax with v | ⟨n, v⟩
      · exact v.ge
      · exact (f n).trans v.ge
    rcases medido_ou_suposto b p with u | ⟨_, u⟩ <;> rw [u]
    · exact ⟨⟨a, a, .inl le_rfl⟩, c, t⟩
    · exact ⟨⟨a, h0, .inr hp⟩, c, t⟩

omit [IsStrictOrderedRing K] in
/-- Nessa série completa, a chuva e a ET0 nunca são negativas. -/
lemma completa_nao_negativa {cap : K} {l1 l2 : List (K × K)}
    (h : List.Forall₂ (fun a b => Chove cap a b ∧ 0 ≤ a.2 ∧ a.2 ≤ b.2) l1 l2) : ∀ d ∈ l2, 0 ≤ d.1 ∧ 0 ≤ d.2 := by
  induction h with
  | nil => simp
  | cons hd _ ih =>
    intro d hm
    rcases List.mem_cons.mp hm with rfl | hm
    · exact ⟨hd.1.2.1, hd.2.1.trans hd.2.2⟩
    · exact ih d hm

omit [IsStrictOrderedRing K] in
/-- Para a água que sobra: a camada cheia e nenhuma ET0 nos dias sem registro. -/
lemma tempo_umido {cap : K} (h0 : 0 ≤ cap) {dias : List (Dia K)} {l : List (K × K)} (h : TempoReal emax dias l) :
    List.Forall₂ (fun a b => Chove cap a b ∧ 0 ≤ b.2 ∧ b.2 ≤ a.2) l (completar cap 0 dias) := by
  induction h with
  | nil => exact .nil
  | @cons d x dias l hc _ ih =>
    obtain ⟨a, b, c, e, _⟩ := hc
    refine .cons ?_ ih
    simp only [Chove]
    have t : 0 ≤ d.et0.getD 0 ∧ d.et0.getD 0 ≤ x.2 := by
      rcases medido_ou_suposto e 0 with v | ⟨_, v⟩ <;> rw [v]
      · exact ⟨c, le_rfl⟩
      · exact ⟨le_rfl, c⟩
    rcases medido_ou_suposto b cap with u | ⟨_, u⟩ <;> rw [u]
    · exact ⟨⟨a, a, .inl le_rfl⟩, t⟩
    · exact ⟨⟨a, h0, .inr le_rfl⟩, t⟩

end

/-- O que se sabe do solo: a TEW e a REW estão nas faixas da textura, com a REW menor que a TEW. -/
structure NaTextura (tmin tmax rmin rmax T R : K) : Prop where
  rew : 0 ≤ rmin
  camada : 0 < tmin
  limites : rmax < tmax
  tew_de : tmin ≤ T
  tew_ate : T ≤ tmax
  rew_de : rmin ≤ R
  rew_ate : R ≤ rmax
  ordem : R < T

section
variable {emax tmin tmax rmin rmax T R kcb kcmax few : K}

/-- **A evaporação do período está garantida para toda a textura**: qualquer que seja a TEW e a REW do solo dentro das
faixas da FAO, a umidade no começo da série e o tempo dos dias sem registro, o que a camada evaporou está entre os
dois limites do laudo. -/
theorem evaporacao_garantida_no_periodo (hs : NaTextura tmin tmax rmin rmax T R) (h2 : kcb ≤ kcmax) (h3 : 0 ≤ few)
    (h4 : 0 ≤ kcmax) {dias : List (Dia K)} {D0 V : K} (h : Saida emax (evaporacao T R kcb kcmax few) dias D0 V)
    (d0 : 0 ≤ D0) (d1 : D0 ≤ T) :
    (faixaTotal tmin tmax rmin rmax (kcmax - kcb) (few * kcmax) emax dias).1 ≤ V ∧
      V ≤ (faixaTotal tmin tmax rmin rmax (kcmax - kcb) (few * kcmax) emax dias).2 := by
  obtain ⟨a1, a2, a3, a4, a5, a6, a7, a8⟩ := hs
  have hk : 0 ≤ kcmax - kcb := sub_nonneg.mpr h2
  have ht : 0 ≤ few * kcmax := mul_nonneg h3 h4
  have hT : 0 ≤ T := a2.le.trans a4
  obtain ⟨l, hl, rfl⟩ := saida_e_caminho a8 h
  constructor
  · simpa [faixaTotal] using total_cresce hk ht a2.le a4 (by linarith : T - R ≤ tmax - rmin) (tempo_minimo hl)
      (w1 := 0) (w2 := T - D0) (S1 := 0) (S2 := 0) le_rfl (by linarith) le_rfl (by linarith)
  · have g := tempo_maximo a5 (hT.trans a5) hl
    have p1 := total_cresce hk ht hT le_rfl (le_refl (T - R)) g
      (w1 := T - D0) (w2 := T) (S1 := 0) (S2 := 0) (by linarith) hT le_rfl (by linarith)
    have p2 := total_cresce_na_textura hk ht hT a8 a3 a5 a7 (completa_nao_negativa g)
      (w1 := T) (w2 := tmax) (S1 := 0) (S2 := 0) hT le_rfl (hT.trans a5) le_rfl (by simp) (by simp)
    simp only [zero_add] at p1 p2
    exact p1.trans p2

/-- **A evaporação dos últimos dias está garantida do mesmo modo**, qualquer que fosse a umidade no começo da série. -/
theorem evaporacao_garantida_nos_ultimos_dias (hs : NaTextura tmin tmax rmin rmax T R) (h2 : kcb ≤ kcmax)
    (h3 : 0 ≤ few) (h4 : 0 ≤ kcmax) {antes ult : List (Dia K)} {D0 D1 V : K}
    (ha : Historia emax (evaporacao T R kcb kcmax few) antes D0 D1)
    (h : Saida emax (evaporacao T R kcb kcmax few) ult D1 V) (d0 : 0 ≤ D0) (d1 : D0 ≤ T) :
    (faixaFim tmin tmax rmin rmax (kcmax - kcb) (few * kcmax) emax antes ult).1 ≤ V ∧
      V ≤ (faixaFim tmin tmax rmin rmax (kcmax - kcb) (few * kcmax) emax antes ult).2 := by
  obtain ⟨a1, a2, a3, a4, a5, a6, a7, a8⟩ := hs
  have hk : 0 ≤ kcmax - kcb := sub_nonneg.mpr h2
  have ht : 0 ≤ few * kcmax := mul_nonneg h3 h4
  have hT : 0 ≤ T := a2.le.trans a4
  have hf : PassoValido T (evaporacao T R kcb kcmax few) := evaporacao_valida (a1.trans a6) a8 h2 h3 h4
  have dentro := faixa_contem_o_real (dobras := fun _ => []) hf ha le_rfl d0 d1 le_rfl
  have limites := faixa_dentro_do_solo (dobras := fun _ => []) hf ha le_rfl d0 d1 le_rfl
  have e1 : D1 ≤ T := dentro.2.trans limites.2
  obtain ⟨la, hla, ra⟩ := historia_e_caminho a8 ha
  obtain ⟨l, hl, rfl⟩ := saida_e_caminho a8 h
  constructor
  · simpa [faixaFim] using total_cresce hk ht a2.le a4 (by linarith : T - R ≤ tmax - rmin) (tempo_minimo hl)
      (w1 := 0) (w2 := T - D1) (S1 := 0) (S2 := 0) le_rfl (by linarith) le_rfl (by linarith)
  · have p1 := resto_do_caminho hk ht hT a5 (sub_pos.mpr a8) (by linarith : T - R ≤ tmax - rmin)
      (tempo_umido (hT.trans a5) hla) (w1 := T - D0) (w2 := tmax) (by linarith) (by linarith)
    rw [ra] at p1
    simpa [faixaFim] using total_cresce hk ht hT a5 (by linarith : tmin - rmax ≤ T - R)
      (tempo_maximo le_rfl (hT.trans a5) hl) (w1 := T - D1) (S1 := 0) (S2 := 0) (by linarith)
      ((by linarith : 0 ≤ T - D1).trans p1) le_rfl (by linarith)

end

end GeoMaker
