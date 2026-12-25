import GeoMakerProvas.Faixa

namespace GeoMaker

variable {K : Type*} [Field K] [LinearOrder K] [IsStrictOrderedRing K]

/-- `fracaoP` de agua.js (FAO-56 de 2025, Eq. 8.5): p = p_tab × f + 0,04 × (5 − ETc), entre 0,1 e 0,8. -/
def fracaoP (pTab fator etc : K) : K := limitar (pTab * fator + 4 / 100 * (5 - etc)) (1 / 10) (8 / 10)

/-- A fração p fica sempre entre 0,1 e 0,8. -/
theorem fracaoP_entre (pTab fator etc : K) : 1 / 10 ≤ fracaoP pTab fator etc ∧ fracaoP pTab fator etc ≤ 8 / 10 :=
  limitar_entre (by norm_num) _

/-- Quanto maior a demanda do dia, menor (ou igual) a fração p: a cultura sente a falta de água mais cedo. -/
theorem fracaoP_decresce {pTab fator c c' : K} (h : c ≤ c') : fracaoP pTab fator c' ≤ fracaoP pTab fator c := by
  unfold fracaoP limitar
  exact min_le_min_right _ (max_le_max_right _ (by linarith))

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

/-- O que as provas exigem da fração p, vista como função da ETc do dia (`pDoDia` de agua.js): fica entre 0 e 1,
não cresce com a demanda, e a demanda dividida por 1 − p cresce com a demanda. -/
structure RegraP (p : K → K) : Prop where
  positiva : ∀ c, 0 < p c
  menor_que_um : ∀ c, p c < 1
  decresce : ∀ c c', c ≤ c' → p c' ≤ p c
  estresse : ∀ c c', 0 ≤ c → c ≤ c' → c * (1 - p c') ≤ c' * (1 - p c)

/-- A fração das tabelas da FAO, ajustada à textura e à demanda do dia, cumpre as exigências sempre que
p_tab × f ≤ 0,8, o que é verdade para todas as culturas do aplicativo. -/
theorem regra_da_tabela {pTab fator : K} (hp : pTab * fator ≤ 8 / 10) : RegraP (fracaoP pTab fator) where
  positiva c := lt_of_lt_of_le (by norm_num) (fracaoP_entre pTab fator c).1
  menor_que_um c := lt_of_le_of_lt (fracaoP_entre pTab fator c).2 (by norm_num)
  decresce _ _ h := fracaoP_decresce h
  estresse _ _ h0 h := demanda_sobre_estresse hp h0 h

/-- `pDoLimiar` de agua.js: fração p da cultura que não tolera umidade abaixo de `a` vezes a da capacidade de campo
(arroz de sequeiro, a = 0,9), com as umidades na capacidade de campo (`cc`) e no ponto de murcha (`pmp`). -/
def pDoLimiar (a cc pmp : K) : K := limitar ((1 - a) * cc / (cc - pmp)) (1 / 10) (8 / 10)

/-- **O limite do arroz de sequeiro é exatamente o da FAO**: quando a cultura gasta a fração p calculada, a umidade
do solo é `a` vezes a da capacidade de campo. Vale quando a fração cai entre 0,1 e 0,8, como em todas as texturas. -/
theorem limiar_exato {a cc pmp : K} (h : pmp < cc) (h1 : 1 / 10 * (cc - pmp) ≤ (1 - a) * cc)
    (h2 : (1 - a) * cc ≤ 8 / 10 * (cc - pmp)) : cc - pDoLimiar a cc pmp * (cc - pmp) = a * cc := by
  have hs : 0 < cc - pmp := sub_pos.mpr h
  unfold pDoLimiar
  rw [limitar_dentro ((le_div_iff₀ hs).mpr h1) ((div_le_iff₀ hs).mpr h2), div_mul_cancel₀ _ hs.ne']
  ring

/-- A fração fixa do arroz de sequeiro também cumpre as exigências, em qualquer solo. -/
theorem regra_do_limiar (a cc pmp : K) : RegraP (fun _ => pDoLimiar a cc pmp) where
  positiva _ := lt_of_lt_of_le (by norm_num) (limitar_entre (by norm_num) _).1
  menor_que_um _ := lt_of_le_of_lt (limitar_entre (by norm_num) _).2 (by norm_num)
  decresce _ _ _ := le_rfl
  estresse _ _ _ h := by
    have : pDoLimiar a cc pmp ≤ 8 / 10 := (limitar_entre (by norm_num) _).2
    exact mul_le_mul_of_nonneg_right h (by linarith)

/-- `balancoIntervalo` de agua.js: Eq. 8.6 e 8.7 do FAO-56 de 2025 num dia, com ETc = Kc × ET0 e a fração `p` do dia. -/
def balanco (taw kc : K) (p : K → K) (et0 D : K) : K :=
  let c := kc * et0
  let raw := p c * taw
  min taw (D + c * (if D ≤ raw then 1 else (taw - D) / ((1 - p c) * taw)))

/-- Pontos em que a função do dia muda de inclinação, como em agua.js. -/
def dobrasBalanco (taw kc : K) (p : K → K) (et0 : K) : List K := [p (kc * et0) * taw, taw - kc * et0]

omit [IsStrictOrderedRing K] in
lemma balanco_e_passo (taw kc : K) (p : K → K) (et0 D : K) :
    balanco taw kc p et0 D = passo taw (p (kc * et0) * taw) (kc * et0) D := by
  simp only [balanco, passo, coef]
  rw [show taw - p (kc * et0) * taw = (1 - p (kc * et0)) * taw by ring]

lemma raw_menor_que_taw {taw : K} {p : K → K} (h : 0 < taw) (hp : RegraP p) (c : K) : p c * taw < taw := by
  nlinarith [hp.menor_que_um c]

lemma raw_positiva {taw : K} {p : K → K} (h : 0 < taw) (hp : RegraP p) (c : K) : 0 < p c * taw :=
  mul_pos (hp.positiva c) h

/-- Mais demanda deixa o solo mais seco (ou igual) no fim do dia. -/
theorem balanco_demanda {taw kc e e' D : K} {p : K → K} (ht : 0 < taw) (hk : 0 ≤ kc) (hp : RegraP p)
    (h0 : 0 ≤ e) (h : e ≤ e') (hD : D ≤ taw) : balanco taw kc p e D ≤ balanco taw kc p e' D := by
  have hc0 : 0 ≤ kc * e := mul_nonneg hk h0
  have hc : kc * e ≤ kc * e' := mul_le_mul_of_nonneg_left h hk
  simp only [balanco_e_passo, passo]
  set c := kc * e
  set c' := kc * e'
  refine min_le_min_left _ (add_le_add_right ?_ D)
  have k1 := coef_entre (raw_menor_que_taw ht hp c) hD
  have key := hp.estresse c c' hc0 hc
  by_cases hr : D ≤ p c' * taw
  · rw [show coef taw (p c' * taw) D = 1 by simp [coef, hr]]
    nlinarith [mul_le_mul_of_nonneg_left k1.2 hc0]
  · have hr' := not_le.mp hr
    have s' : 0 < taw - p c' * taw := sub_pos.mpr (raw_menor_que_taw ht hp c')
    have s : 0 < taw - p c * taw := sub_pos.mpr (raw_menor_que_taw ht hp c)
    rw [show coef taw (p c' * taw) D = (taw - D) / (taw - p c' * taw) by simp [coef, hr]]
    have g : c * ((taw - D) / (taw - p c * taw)) ≤ c' * ((taw - D) / (taw - p c' * taw)) := by
      rw [← mul_div_assoc, ← mul_div_assoc, div_le_div_iff₀ s s']
      nlinarith [mul_le_mul_of_nonneg_right key (mul_nonneg ht.le (sub_nonneg.mpr hD))]
    refine le_trans ?_ g
    refine mul_le_mul_of_nonneg_left ?_ hc0
    unfold coef
    split_ifs with hh
    · have : p c' * taw ≤ p c * taw := mul_le_mul_of_nonneg_right (hp.decresce c c' hc) ht.le
      exact (one_le_div s).mpr (by linarith)
    · exact le_rfl

/-- O balanço do aplicativo cumpre todas as exigências dos teoremas da faixa, para qualquer solo (TAW > 0),
cultura (Kc ≥ 0) e clima, com a fração p da tabela ou com a fixa. -/
theorem balanco_valido {taw kc : K} {p : K → K} (ht : 0 < taw) (hk : 0 ≤ kc) (hp : RegraP p) :
    PassoValido taw (balanco taw kc p) where
  capacidade := ht.le
  cresce e _ D D' h h' := by
    simp only [balanco_e_passo]
    exact passo_cresce (raw_menor_que_taw ht hp _) h h'
  perde e he D hD := by
    simp only [balanco_e_passo]
    exact (passo_entre (raw_menor_que_taw ht hp _) (mul_nonneg hk he) hD).1
  cabe e D := min_le_left _ _
  aproxima e he D D' h _ := by
    simp only [balanco_e_passo]
    exact passo_aproxima (raw_menor_que_taw ht hp _) (mul_nonneg hk he) h
  demanda e e' h0 h D _ hD := balanco_demanda ht hk hp h0 h hD

/-- **A decisão do laudo vale para toda umidade inicial**: com a função e as dobras do aplicativo, "irrigar"
garante que a água fácil acabou e "aguardar", que ainda há, qualquer que fosse a umidade no começo da série. -/
theorem decisao_do_laudo {taw kc emax raw D0 Df : K} {p : K → K} (ht : 0 < taw) (hk : 0 ≤ kc) (hp : RegraP p)
    {dias : List (Dia K)} (h : Historia emax (balanco taw kc p) dias D0 Df) (h1 : 0 ≤ D0) (h2 : D0 ≤ taw) :
    let x := propagar taw emax (balanco taw kc p) (dobrasBalanco taw kc p) dias (0, taw)
    (decisao raw x.1 x.2 = .irrigar → raw ≤ Df) ∧ (decisao raw x.1 x.2 = .aguardar → Df < raw) :=
  ⟨fun hd => irrigar_vale_sempre (balanco_valido ht hk hp) hd h h1 h2,
    fun hd => aguardar_vale_sempre (balanco_valido ht hk hp) hd h h1 h2⟩

end GeoMaker
