import GeoMakerProvas.Basico
import Mathlib.Algebra.Order.Chebyshev

namespace GeoMaker

open Finset

variable {K : Type*} [Field K] [LinearOrder K] [IsStrictOrderedRing K] {ι : Type*}

/-- Probabilidade de cada classe de solo: a pontuação dividida pela soma das pontuações. -/
def probabilidade (s : Finset ι) (p : ι → K) (i : ι) : K := p i / ∑ j ∈ s, p j

/-- **As probabilidades das classes são probabilidades de verdade**: entre 0 e 1 e com soma 1. -/
theorem probabilidades_somam_um {s : Finset ι} {p : ι → K} (h0 : ∀ i ∈ s, 0 ≤ p i) (hs : 0 < ∑ j ∈ s, p j) :
    (∑ i ∈ s, probabilidade s p i = 1) ∧ ∀ i ∈ s, 0 ≤ probabilidade s p i ∧ probabilidade s p i ≤ 1 := by
  unfold probabilidade
  refine ⟨by rw [← sum_div, div_self hs.ne'], fun i hi => ⟨div_nonneg (h0 i hi) hs.le, ?_⟩⟩
  rw [div_le_one hs]
  exact single_le_sum h0 hi

/-- A média ponderada pelas probabilidades (areia, silte, argila, pH, V%...) fica entre o menor e o maior valor. -/
theorem media_ponderada_entre {s : Finset ι} {w x : ι → K} {lo hi : K} (h0 : ∀ i ∈ s, 0 ≤ w i)
    (h1 : ∑ i ∈ s, w i = 1) (hx : ∀ i ∈ s, lo ≤ x i ∧ x i ≤ hi) :
    lo ≤ ∑ i ∈ s, w i * x i ∧ ∑ i ∈ s, w i * x i ≤ hi := by
  constructor
  · calc lo = ∑ i ∈ s, w i * lo := by rw [← sum_mul, h1, one_mul]
      _ ≤ _ := sum_le_sum fun i hi' => mul_le_mul_of_nonneg_left (hx i hi').1 (h0 i hi')
  · calc _ ≤ ∑ i ∈ s, w i * hi := sum_le_sum fun i hi' => mul_le_mul_of_nonneg_left (hx i hi').2 (h0 i hi')
      _ = hi := by rw [← sum_mul, h1, one_mul]

/-- **A correlação fica entre −1 e 1** (Pearson, e Spearman sobre os postos): o quadrado de Σxy nunca passa de
Σx² × Σy², com x e y já centrados na média. -/
theorem correlacao_ate_um (s : Finset ι) (x y : ι → K) (hx : 0 < ∑ i ∈ s, x i ^ 2) (hy : 0 < ∑ i ∈ s, y i ^ 2) :
    (∑ i ∈ s, x i * y i) ^ 2 / ((∑ i ∈ s, x i ^ 2) * ∑ i ∈ s, y i ^ 2) ≤ 1 := by
  rw [div_le_one (mul_pos hx hy)]
  exact sum_mul_sq_le_sq_mul_sq s x y

/-- Índice de concentração da chuva de Oliver (1980): 100 Σp² / (Σp)². -/
def concentracao (s : Finset ι) (p : ι → K) : K := 100 * (∑ i ∈ s, p i ^ 2) / (∑ i ∈ s, p i) ^ 2

/-- **O índice de concentração da chuva tem limites exatos**: de 100/n (chuva igual em todos os meses) a 100
(toda a chuva num mês só). Com 12 meses, de 8,33 a 100. -/
theorem concentracao_entre {s : Finset ι} {p : ι → K} (h0 : ∀ i ∈ s, 0 ≤ p i) (hs : 0 < ∑ i ∈ s, p i) :
    100 / (s.card : K) ≤ concentracao s p ∧ concentracao s p ≤ 100 := by
  have hq : 0 < (∑ i ∈ s, p i) ^ 2 := by positivity
  have hn : 0 < (s.card : K) := by
    rcases s.eq_empty_or_nonempty with rfl | h
    · simp at hs
    · exact_mod_cast h.card_pos
  unfold concentracao
  constructor
  · rw [div_le_div_iff₀ hn hq]
    have := sq_sum_le_card_mul_sum_sq (s := s) (f := p)
    nlinarith
  · rw [div_le_iff₀ hq]
    have : ∑ i ∈ s, p i ^ 2 ≤ (∑ i ∈ s, p i) ^ 2 := by
      rw [sq (∑ i ∈ s, p i), sum_mul]
      refine sum_le_sum fun i hi => ?_
      rw [sq]
      exact mul_le_mul_of_nonneg_left (single_le_sum h0 hi) (h0 i hi)
    linarith

end GeoMaker
