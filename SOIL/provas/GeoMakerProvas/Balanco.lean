import GeoMakerProvas.Faixa

namespace GeoMaker

variable {K : Type*} [Field K] [LinearOrder K] [IsStrictOrderedRing K]

/-- `fracaoP` de agua.js (FAO-56, Tabela 22): p = p_tab × f + 0,04 × (5 − ETc), entre 0,1 e 0,8. -/
def fracaoP (pTab fator etc : K) : K := limitar (pTab * fator + 4 / 100 * (5 - etc)) (1 / 10) (8 / 10)

/-- A fração p fica sempre entre 0,1 e 0,8. -/
theorem fracaoP_entre (pTab fator etc : K) : 1 / 10 ≤ fracaoP pTab fator etc ∧ fracaoP pTab fator etc ≤ 8 / 10 :=
  limitar_entre (by norm_num) _

/-- Quanto maior a demanda do dia, menor (ou igual) a fração p: a cultura sente a falta de água mais cedo. -/
theorem fracaoP_decresce {pTab fator c c' : K} (h : c ≤ c') : fracaoP pTab fator c' ≤ fracaoP pTab fator c := by
  unfold fracaoP limitar
  exact min_le_min_right _ (max_le_max_right _ (by linarith))

/-- `balancoIntervalo` de agua.js: Eq. 84 a 86 do FAO-56 num dia, com ETc = Kc × ET0. -/
def balanco (taw kc pTab fator et0 D : K) : K :=
  let c := kc * et0
  let p := fracaoP pTab fator c
  let raw := p * taw
  min taw (D + c * (if D ≤ raw then 1 else (taw - D) / ((1 - p) * taw)))

/-- Pontos em que a função do dia muda de inclinação, como em agua.js. -/
def dobrasBalanco (taw kc pTab fator et0 : K) : List K := [fracaoP pTab fator (kc * et0) * taw, taw - kc * et0]

omit [IsStrictOrderedRing K] in
lemma balanco_e_passo (taw kc pTab fator et0 D : K) :
    balanco taw kc pTab fator et0 D = passo taw (fracaoP pTab fator (kc * et0) * taw) (kc * et0) D := by
  simp only [balanco, passo, coef]
  rw [show taw - fracaoP pTab fator (kc * et0) * taw = (1 - fracaoP pTab fator (kc * et0)) * taw by ring]

lemma raw_menor_que_taw {taw : K} (h : 0 < taw) (pTab fator c : K) : fracaoP pTab fator c * taw < taw := by
  have := (fracaoP_entre pTab fator c).2
  nlinarith

lemma raw_positiva {taw : K} (h : 0 < taw) (pTab fator c : K) : 0 < fracaoP pTab fator c * taw :=
  mul_pos (lt_of_lt_of_le (by norm_num) (fracaoP_entre pTab fator c).1) h

lemma estresse_escrito (x : K) :
    1 - limitar x (1 / 10) (8 / 10) = max (min (1 - x) (9 / 10)) (2 / 10) := by
  simp only [limitar, min_def, max_def]
  split_ifs <;> linarith

/-- Demanda dividida pela fração de estresse (1 − p) cresce com a demanda; vale quando p_tab × f ≤ 0,8. -/
lemma demanda_sobre_estresse {pTab fator c c' : K} (hp : pTab * fator ≤ 8 / 10) (h0 : 0 ≤ c) (h : c ≤ c') :
    c * (1 - fracaoP pTab fator c') ≤ c' * (1 - fracaoP pTab fator c) := by
  have h0' : 0 ≤ c' := h0.trans h
  simp only [fracaoP, estresse_escrito]
  rw [mul_max_of_nonneg _ _ h0, mul_max_of_nonneg _ _ h0', mul_min_of_nonneg _ _ h0, mul_min_of_nonneg _ _ h0']
  refine max_le_max (min_le_min ?_ ?_) ?_
  · nlinarith [mul_le_mul_of_nonneg_right h (by linarith : (0 : K) ≤ 8 / 10 - pTab * fator)]
  · linarith
  · linarith

/-- Mais demanda deixa o solo mais seco (ou igual) no fim do dia. -/
theorem balanco_demanda {taw kc pTab fator e e' D : K} (ht : 0 < taw) (hk : 0 ≤ kc) (hp : pTab * fator ≤ 8 / 10)
    (h0 : 0 ≤ e) (h : e ≤ e') (hD : D ≤ taw) :
    balanco taw kc pTab fator e D ≤ balanco taw kc pTab fator e' D := by
  have hc0 : 0 ≤ kc * e := mul_nonneg hk h0
  have hc : kc * e ≤ kc * e' := mul_le_mul_of_nonneg_left h hk
  simp only [balanco_e_passo, passo]
  set c := kc * e
  set c' := kc * e'
  refine min_le_min_left _ (add_le_add_right ?_ D)
  have k1 := coef_entre (raw_menor_que_taw ht pTab fator c) hD
  have q' := fracaoP_entre pTab fator c'
  have q := fracaoP_entre pTab fator c
  have key := demanda_sobre_estresse hp hc0 hc
  by_cases hr : D ≤ fracaoP pTab fator c' * taw
  · rw [show coef taw (fracaoP pTab fator c' * taw) D = 1 by simp [coef, hr]]
    nlinarith [mul_le_mul_of_nonneg_left k1.2 hc0]
  · have hr' := not_le.mp hr
    have s' : 0 < taw - fracaoP pTab fator c' * taw := sub_pos.mpr (raw_menor_que_taw ht pTab fator c')
    have s : 0 < taw - fracaoP pTab fator c * taw := sub_pos.mpr (raw_menor_que_taw ht pTab fator c)
    rw [show coef taw (fracaoP pTab fator c' * taw) D = (taw - D) / (taw - fracaoP pTab fator c' * taw) by
      simp [coef, hr]]
    have g : c * ((taw - D) / (taw - fracaoP pTab fator c * taw)) ≤
        c' * ((taw - D) / (taw - fracaoP pTab fator c' * taw)) := by
      rw [← mul_div_assoc, ← mul_div_assoc, div_le_div_iff₀ s s']
      nlinarith [mul_le_mul_of_nonneg_right key (mul_nonneg ht.le (sub_nonneg.mpr hD))]
    refine le_trans ?_ g
    refine mul_le_mul_of_nonneg_left ?_ hc0
    unfold coef
    split_ifs with hh
    · have : fracaoP pTab fator c' ≤ fracaoP pTab fator c := fracaoP_decresce hc
      exact (one_le_div s).mpr (by linarith)
    · exact le_rfl

/-- O balanço do aplicativo cumpre todas as exigências dos teoremas da faixa, para qualquer solo (TAW > 0),
cultura (Kc ≥ 0) e clima, desde que p_tab × f ≤ 0,8 (verdade para todas as culturas da tabela). -/
theorem balanco_valido {taw kc pTab fator : K} (ht : 0 < taw) (hk : 0 ≤ kc) (hp : pTab * fator ≤ 8 / 10) :
    PassoValido taw (balanco taw kc pTab fator) where
  capacidade := ht.le
  cresce e _ D D' h h' := by
    simp only [balanco_e_passo]
    exact passo_cresce (raw_menor_que_taw ht _ _ _) h h'
  perde e he D hD := by
    simp only [balanco_e_passo]
    exact (passo_entre (raw_menor_que_taw ht _ _ _) (mul_nonneg hk he) hD).1
  cabe e D := min_le_left _ _
  aproxima e he D D' h _ := by
    simp only [balanco_e_passo]
    exact passo_aproxima (raw_menor_que_taw ht _ _ _) (mul_nonneg hk he) h
  demanda e e' h0 h D _ hD := balanco_demanda ht hk hp h0 h hD

/-- **A decisão do laudo vale para toda umidade inicial**: com a função e as dobras do aplicativo, "irrigar"
garante que a água fácil acabou e "aguardar", que ainda há, qualquer que fosse a umidade no começo da série. -/
theorem decisao_do_laudo {taw kc pTab fator emax raw D0 Df : K} (ht : 0 < taw) (hk : 0 ≤ kc)
    (hp : pTab * fator ≤ 8 / 10) {dias : List (Dia K)}
    (h : Historia emax (balanco taw kc pTab fator) dias D0 Df) (h1 : 0 ≤ D0) (h2 : D0 ≤ taw) :
    let x := propagar taw emax (balanco taw kc pTab fator) (dobrasBalanco taw kc pTab fator) dias (0, taw)
    (decisao raw x.1 x.2 = .irrigar → raw ≤ Df) ∧ (decisao raw x.1 x.2 = .aguardar → Df < raw) :=
  ⟨fun hd => irrigar_vale_sempre (balanco_valido ht hk hp) hd h h1 h2,
    fun hd => aguardar_vale_sempre (balanco_valido ht hk hp) hd h h1 h2⟩

end GeoMaker
