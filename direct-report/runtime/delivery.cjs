function createDelivery({ s3, PutObjectCommand, bucket }) {
  return {
    async reserve(day) {
      try {
        await s3.send(
          new PutObjectCommand({
            Bucket: bucket,
            Key: `reservations/${day}`,
            Body: "reserved",
            IfNoneMatch: "*",
          })
        );
        return true;
      } catch (error) {
        if (error.$metadata?.httpStatusCode === 412) return false;
        throw error;
      }
    },
  };
}

module.exports = { createDelivery };
