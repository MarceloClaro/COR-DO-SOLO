import GeoMakerProvas.Basico

namespace GeoMaker

variable {K : Type*} [Field K] [LinearOrder K] [IsStrictOrderedRing K]

/-- Coeficiente que freia a perda de água quando o solo seca além de `r`: é o Ks da Eq. 8.6 e o Kr da
Eq. 7.6 do FAO-56 de 2025. `L` é a água que cabe (TAW ou TEW) e `D`, a que falta. -/
def coef (L r D : K) : K := if D ≤ r then 1 else (L - D) / (L - r)

/-- Água que falta no fim do dia, com demanda `a` e a perda freada por `coef`. -/
def passo (L r a D : K) : K := min L (D + a * coef L r D)

/-- O coeficiente fica sempre entre 0 e 1. -/
theorem coef_entre {L r D : K} (hr : r < L) (hD : D ≤ L) : 0 ≤ coef L r D ∧ coef L r D ≤ 1 := by
  unfold coef
  have hs : 0 < L - r := sub_pos.mpr hr
  split_ifs with h
  · exact ⟨zero_le_one, le_rfl⟩
  · push Not at h
    exact ⟨div_nonneg (by linarith) hs.le, (div_le_one hs).mpr (by linarith)⟩

/-- Quanto mais seco o solo, menor (ou igual) o coeficiente. -/
theorem coef_decresce {L r D D' : K} (hr : r < L) (h : D ≤ D') : coef L r D' ≤ coef L r D := by
  unfold coef
  have hs : 0 < L - r := sub_pos.mpr hr
  split_ifs with h1 h2 h2
  · exact le_rfl
  · exact absurd (h.trans h1) h2
  · push Not at h1
    exact (div_le_one hs).mpr (by linarith)
  · exact div_le_div_of_nonneg_right (by linarith) hs.le

/-- A água que falta nunca passa da capacidade nem diminui por evapotranspiração. -/
theorem passo_entre {L r a D : K} (hr : r < L) (ha : 0 ≤ a) (hD : D ≤ L) : D ≤ passo L r a D ∧ passo L r a D ≤ L := by
  have hc := (coef_entre hr hD).1
  exact ⟨le_min hD (by nlinarith [mul_nonneg ha hc]), min_le_left _ _⟩

/-- Quem começa o dia com menos água termina com menos água (ou igual): a ordem não se inverte. -/
theorem passo_cresce {L r a D D' : K} (hr : r < L) (h : D ≤ D') (hD' : D' ≤ L) :
    passo L r a D ≤ passo L r a D' := by
  have hs : 0 < L - r := sub_pos.mpr hr
  unfold passo coef
  split_ifs with h1 h2 h2
  · exact min_le_min_left _ (by linarith)
  · push Not at h2
    refine le_min (min_le_left _ _) ?_
    have ht : (L - D') / (L - r) * (L - r) = L - D' := div_mul_cancel₀ _ hs.ne'
    have ht0 : 0 ≤ (L - D') / (L - r) := div_nonneg (by linarith) hs.le
    have ht1 : (L - D') / (L - r) ≤ 1 := (div_le_one hs).mpr (by linarith)
    set t := (L - D') / (L - r)
    rcases le_total a (L - r) with ha' | ha'
    · refine (min_le_right _ _).trans ?_
      nlinarith [mul_le_mul_of_nonneg_right ht1 (sub_nonneg.mpr ha')]
    · refine (min_le_left _ _).trans ?_
      nlinarith [mul_nonneg ht0 (sub_nonneg.mpr ha')]
  · exact absurd (h.trans h2) h1
  · push Not at h1 h2
    have ht : (L - D) / (L - r) * (L - r) = L - D := div_mul_cancel₀ _ hs.ne'
    have ht' : (L - D') / (L - r) * (L - r) = L - D' := div_mul_cancel₀ _ hs.ne'
    have h0 : 0 ≤ (L - D') / (L - r) := div_nonneg (by linarith) hs.le
    have hle : (L - D') / (L - r) ≤ (L - D) / (L - r) := div_le_div_of_nonneg_right (by linarith) hs.le
    set t := (L - D) / (L - r)
    set t' := (L - D') / (L - r)
    refine le_min (min_le_left _ _) ?_
    rcases le_total a (L - r) with ha' | ha'
    · refine (min_le_right _ _).trans ?_
      nlinarith [mul_le_mul_of_nonneg_right hle (sub_nonneg.mpr ha')]
    · refine (min_le_left _ _).trans ?_
      nlinarith [mul_nonneg h0 (sub_nonneg.mpr ha')]

/-- A diferença entre dois estados não aumenta de um dia para o outro: a dúvida inicial só diminui. -/
theorem passo_aproxima {L r a D D' : K} (hr : r < L) (ha : 0 ≤ a) (h : D ≤ D') :
    passo L r a D' - passo L r a D ≤ D' - D := by
  have hc := coef_decresce hr h
  have hm : a * coef L r D' ≤ a * coef L r D := mul_le_mul_of_nonneg_left hc ha
  unfold passo
  rcases le_total L (D + a * coef L r D) with h1 | h1
  · rw [min_eq_left h1]
    linarith [min_le_left L (D' + a * coef L r D')]
  · rw [min_eq_right h1]
    linarith [min_le_right L (D' + a * coef L r D')]

end GeoMaker
