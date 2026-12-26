import GeoMakerProvas.Laminas

namespace GeoMaker

variable {K : Type*} [Field K] [LinearOrder K] [IsStrictOrderedRing K]

/-- Peso de uma estação do INMET a `d` km do ponto. -/
def pesoEstacao (d0 d : K) : K := 1 / (d + d0) ^ 2

/-- Média das estações para um ponto: `v` traz a distância e o valor de cada uma. -/
def mediaEstacoes (d0 : K) (v : List (K × K)) : K :=
  (v.map fun e => pesoEstacao d0 e.1 * e.2).sum / (v.map fun e => pesoEstacao d0 e.1).sum

/-- Quanto mais perto está a estação, maior é o peso dela, e nenhuma pesa zero. -/
theorem perto_pesa_mais {d0 d d' : K} (h0 : 0 < d0) (hd : 0 ≤ d) (h : d ≤ d') :
    0 < pesoEstacao d0 d' ∧ pesoEstacao d0 d' ≤ pesoEstacao d0 d := by
  have h1 : 0 < d + d0 := by linarith
  have h2 : 0 < d' + d0 := by linarith
  unfold pesoEstacao
  exact ⟨by positivity, one_div_le_one_div_of_le (by positivity) (pow_le_pow_left₀ h1.le (by linarith) 2)⟩

/-- **O valor usado no ponto fica entre o menor e o maior das estações**: vale para o vento, a umidade mínima e o fator,
com qualquer número de estações e a qualquer distância. -/
theorem media_das_estacoes_entre {d0 lo hi : K} (h0 : 0 < d0) {v : List (K × K)} (hv : v ≠ [])
    (hd : ∀ e ∈ v, 0 ≤ e.1) (hx : ∀ e ∈ v, lo ≤ e.2 ∧ e.2 ≤ hi) :
    lo ≤ mediaEstacoes d0 v ∧ mediaEstacoes d0 v ≤ hi := by
  have hp : ∀ e ∈ v, 0 < pesoEstacao d0 e.1 := fun e he => (perto_pesa_mais h0 (hd e he) le_rfl).1
  have hs : 0 < (v.map fun e => pesoEstacao d0 e.1).sum := by
    refine List.sum_pos _ (fun x hx' => ?_) (by simpa using hv)
    obtain ⟨e, he, rfl⟩ := List.mem_map.1 hx'
    exact hp e he
  unfold mediaEstacoes
  rw [le_div_iff₀ hs, div_le_iff₀ hs, ← List.sum_map_mul_left, ← List.sum_map_mul_left]
  exact ⟨List.sum_le_sum fun e he => by nlinarith [hp e he, (hx e he).1],
    List.sum_le_sum fun e he => by nlinarith [hp e he, (hx e he).2]⟩

/-- **Quando o vento a mais dá ET0 a mais**: exatamente quando a parte do ar seco, vezes `Δ + γ`, alcança a parte da
radiação, vezes `0,34 γ`. É o caso do ar seco; em ar quase saturado, mais vento baixa a ET0. -/
theorem et0_e_o_vento {delta gama rn g t u u' es ea : K} (hd : 0 < delta) (hg : 0 < gama) (hu : 0 ≤ u) (h : u < u') :
    et0 delta gama rn g t u es ea ≤ et0 delta gama rn g t u' es ea ↔
      408 / 1000 * delta * (rn - g) * (34 / 100 * gama) ≤ gama * 900 / (t + 273) * (es - ea) * (delta + gama) := by
  have h' : 0 ≤ u' := hu.trans h.le
  have h1 : 0 < delta + gama * (1 + 34 / 100 * u) := by positivity
  have h2 : 0 < delta + gama * (1 + 34 / 100 * u') := by positivity
  unfold et0
  generalize gama * 900 / (t + 273) = q
  have e : (408 / 1000 * delta * (rn - g) + q * u' * (es - ea)) * (delta + gama * (1 + 34 / 100 * u)) -
      (408 / 1000 * delta * (rn - g) + q * u * (es - ea)) * (delta + gama * (1 + 34 / 100 * u')) =
      (u' - u) * (q * (es - ea) * (delta + gama) - 408 / 1000 * delta * (rn - g) * (34 / 100 * gama)) := by ring
  rw [div_le_div_iff₀ h1 h2, ← sub_nonneg, e, mul_nonneg_iff_of_pos_left (sub_pos.mpr h), sub_nonneg]

/-- **A ET0 corrigida tem limites que se podem conferir**: em ar seco, fica entre a conta com o menor vento e o menor
fator das estações e a conta com os maiores. -/
theorem et0_corrigida_entre {delta gama rn g t es ea u u0 u1 k k0 k1 : K} (hd : 0 < delta) (hg : 0 < gama)
    (ht : 0 < t + 273) (hr : g ≤ rn) (hv : ea ≤ es) (h0 : 0 ≤ u0) (hu : u0 ≤ u ∧ u ≤ u1) (hk0 : 0 ≤ k0)
    (hk : k0 ≤ k ∧ k ≤ k1)
    (hs : 408 / 1000 * delta * (rn - g) * (34 / 100 * gama) ≤ gama * 900 / (t + 273) * (es - ea) * (delta + gama)) :
    k0 * et0 delta gama rn g t u0 es ea ≤ k * et0 delta gama rn g t u es ea ∧
      k * et0 delta gama rn g t u es ea ≤ k1 * et0 delta gama rn g t u1 es ea := by
  have sobe : ∀ a b : K, 0 ≤ a → a ≤ b → et0 delta gama rn g t a es ea ≤ et0 delta gama rn g t b es ea := by
    intro a b ha hab
    rcases hab.eq_or_lt with rfl | hlt
    · exact le_rfl
    · exact (et0_e_o_vento hd hg ha hlt).mpr hs
  have pos : ∀ a : K, 0 ≤ a → 0 ≤ et0 delta gama rn g t a es ea := by
    intro a ha
    obtain ⟨h, h1, h2⟩ := et0_em_duas_parcelas (rn := rn) (g := g) (t := t) (es := es) (ea := ea) hd hg ha ht hr hv
    rw [h]
    exact add_nonneg h1 h2
  have hu' : 0 ≤ u := h0.trans hu.1
  exact ⟨mul_le_mul hk.1 (sobe u0 u h0 hu.1) (pos u0 h0) (hk0.trans hk.1),
    mul_le_mul hk.2 (sobe u u1 hu' hu.2) (pos u hu') ((hk0.trans hk.1).trans hk.2)⟩

end GeoMaker
