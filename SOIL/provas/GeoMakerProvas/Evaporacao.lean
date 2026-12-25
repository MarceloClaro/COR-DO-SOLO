import GeoMakerProvas.Faixa

namespace GeoMaker

variable {K : Type*} [Field K] [LinearOrder K] [IsStrictOrderedRing K]

/-- `evaporacaoIntervalo` de agua.js: Eq. 7.3 a 7.10 do FAO-56 de 2025 num dia, para o solo exposto. -/
def evaporacao (tew rew kcb kcmax few et0 D : K) : K :=
  min tew (D + min ((if D ≤ rew then 1 else (tew - D) / (tew - rew)) * (kcmax - kcb)) (few * kcmax) * et0)

/-- Pontos em que a função do dia muda de inclinação, como em agua.js. -/
def dobrasEvaporacao (tew rew kcb kcmax few et0 : K) : List K :=
  let teto := few * kcmax / (kcmax - kcb)
  [rew, tew - min (kcmax - kcb) (few * kcmax) * et0] ++ (if teto < 1 then [tew - teto * (tew - rew)] else [])

/-- A evaporação do dia é o menor entre a do solo que seca e o teto de energia. -/
lemma evaporacao_e_passo {tew rew kcb kcmax few et0 D : K} (he : 0 ≤ et0) :
    evaporacao tew rew kcb kcmax few et0 D =
      min (passo tew rew ((kcmax - kcb) * et0) D) (min tew (D + few * kcmax * et0)) := by
  simp only [evaporacao, passo, coef]
  rw [min_mul_of_nonneg _ _ he, ← min_add_add_left, min_min_min_comm, min_self]
  ring_nf

/-- A evaporação do aplicativo cumpre todas as exigências dos teoremas da faixa. -/
theorem evaporacao_valida {tew rew kcb kcmax few : K} (h0 : 0 ≤ rew) (h1 : rew < tew) (h2 : kcb ≤ kcmax)
    (h3 : 0 ≤ few) (h4 : 0 ≤ kcmax) : PassoValido tew (evaporacao tew rew kcb kcmax few) where
  capacidade := h0.trans h1.le
  cresce e he D D' h h' := by
    simp only [evaporacao_e_passo he]
    exact min_le_min (passo_cresce h1 h h') (min_le_min_left _ (by linarith))
  perde e he D hD := by
    simp only [evaporacao_e_passo he]
    exact le_min (passo_entre h1 (mul_nonneg (by linarith) he) hD).1
      (le_min hD (by linarith [mul_nonneg (mul_nonneg h3 h4) he]))
  cabe e D := min_le_left _ _
  aproxima e he D D' h _ := by
    simp only [evaporacao_e_passo he]
    have a := passo_aproxima (r := rew) (L := tew) h1 (mul_nonneg (sub_nonneg.mpr h2) he) h
    have b : min tew (D' + few * kcmax * e) - min tew (D + few * kcmax * e) ≤ D' - D := by
      rcases le_total tew (D + few * kcmax * e) with u | u
      · rw [min_eq_left u]
        linarith [min_le_left tew (D' + few * kcmax * e)]
      · rw [min_eq_right u]
        linarith [min_le_right tew (D' + few * kcmax * e)]
    rcases le_total (passo tew rew ((kcmax - kcb) * e) D) (min tew (D + few * kcmax * e)) with u | u
    · rw [min_eq_left u]
      linarith [min_le_left (passo tew rew ((kcmax - kcb) * e) D') (min tew (D' + few * kcmax * e))]
    · rw [min_eq_right u]
      linarith [min_le_right (passo tew rew ((kcmax - kcb) * e) D') (min tew (D' + few * kcmax * e))]
  demanda e e' _ h D _ hD := by
    simp only [evaporacao]
    refine min_le_min_left _ (add_le_add_right (mul_le_mul_of_nonneg_left h ?_) D)
    refine le_min (mul_nonneg ?_ (by linarith)) (mul_nonneg h3 h4)
    exact (coef_entre h1 hD).1

/-- O solo exposto nunca evapora mais que a energia disponível permite (few × Kc,max × ET0). -/
theorem evaporacao_ate_a_energia (tew rew kcb kcmax few : K) {et0 : K} (he : 0 ≤ et0) (D : K) :
    evaporacao tew rew kcb kcmax few et0 D - D ≤ few * kcmax * et0 := by
  simp only [evaporacao_e_passo he]
  have := (min_le_right (passo tew rew ((kcmax - kcb) * et0) D) _).trans (min_le_right tew (D + few * kcmax * et0))
  linarith

end GeoMaker
