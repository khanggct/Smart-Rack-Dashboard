// Hồi quy tuyến tính OLS: nhiệt độ = slope * số phút + intercept.
// samples phải được lọc hợp lệ và sắp từ cũ đến mới trước khi gọi.
function predictTemperature(samples, predictedFor) {
  if (samples.length < 2) return null;

  // Chọn mẫu đầu làm phút 0 để không tính trực tiếp với timestamp lớn.
  const firstTime = samples[0].measuredAt.getTime();
  const points = samples.map(sample => ({
    t: (sample.measuredAt.getTime() - firstTime) / 60_000,
    y: sample.temperatureC
  }));

  // 1. Tính trung bình thời gian và nhiệt độ.
  let sumT = 0;
  let sumY = 0;
  for (const point of points) {
    sumT += point.t;
    sumY += point.y;
  }
  const meanT = sumT / points.length;
  const meanY = sumY / points.length;

  // 2. Fit mô hình: tính độ dốc (°C/phút) và hệ số chặn.
  let numerator = 0;
  let denominator = 0;
  for (const point of points) {
    const dt = point.t - meanT;
    numerator += dt * (point.y - meanY);
    denominator += dt * dt;
  }
  if (denominator === 0) return null;
  const slope = numerator / denominator;
  const intercept = meanY - slope * meanT;

  // 3. Predict: thế mốc cần dự đoán vào đường thẳng vừa fit.
  const targetMinute = (predictedFor.getTime() - firstTime) / 60_000;
  const temperature = slope * targetMinute + intercept;
  return Number.isFinite(temperature) ? temperature : null;
}

module.exports = { predictTemperature };
